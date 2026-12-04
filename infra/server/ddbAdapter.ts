/**
 * DynamoDB implementation of OrderStoreAdapter (single table, keys pk/sk, TTL attribute `ttl`).
 * Only published storefronts, orders, idempotency items and counters are written (Requirement 9.15).
 * Nothing here logs.
 */
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import {
  DynamoDBDocumentClient,
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb'
import type { OrderStatus } from '../../src/storefront/api/contract'
import type {
  ImageItem,
  OrderStoreAdapter,
  StoredOrder,
  StoredStorefront,
} from '../../src/storefront/server/adapter'

type Item = Record<string, unknown>

function errorName(e: unknown): string {
  return typeof e === 'object' && e !== null && 'name' in e ? String((e as { name: unknown }).name) : ''
}

const shopKey = (slug: string) => `SHOP#${slug}`
const orderSk = (orderId: string) => `ORDER#${orderId}`
const imageSk = (imageId: string) => `IMAGE#${imageId}`
const CHANGED_SK = 'CHANGED'
const idempSk = (clientRequestId: string) => `IDEMP#${clientRequestId}`

function stripKeys(item: Item): Item {
  const { pk: _pk, sk: _sk, ...rest } = item
  return rest
}

export class DdbAdapter implements OrderStoreAdapter {
  private readonly doc: DynamoDBDocumentClient
  private readonly table: string

  constructor(table: string, client?: DynamoDBDocumentClient) {
    this.table = table
    this.doc =
      client ??
      DynamoDBDocumentClient.from(new DynamoDBClient({ region: process.env.AWS_REGION }), {
        marshallOptions: { removeUndefinedValues: true },
      })
  }

  async getStorefront(slug: string): Promise<StoredStorefront | undefined> {
    const res = await this.doc.send(
      new GetCommand({ TableName: this.table, Key: { pk: shopKey(slug), sk: 'META' } }),
    )
    return res.Item ? (stripKeys(res.Item) as unknown as StoredStorefront) : undefined
  }

  async putStorefront(item: StoredStorefront, opts: { mustNotExist: boolean }): Promise<boolean> {
    try {
      await this.doc.send(
        new PutCommand({
          TableName: this.table,
          Item: { pk: shopKey(item.slug), sk: 'META', ...item },
          ...(opts.mustNotExist ? { ConditionExpression: 'attribute_not_exists(pk)' } : {}),
        }),
      )
      return true
    } catch (e) {
      if (errorName(e) === 'ConditionalCheckFailedException') return false
      throw e
    }
  }

  /** One TransactWriteItems: order item and idempotency item, each `attribute_not_exists(pk)`. */
  async transactCreateOrder(
    order: StoredOrder,
    idempotencyKey: string,
  ): Promise<{ created: true; order: StoredOrder } | { created: false }> {
    try {
      await this.doc.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName: this.table,
                Item: { pk: shopKey(order.slug), sk: orderSk(order.orderId), ...order },
                ConditionExpression: 'attribute_not_exists(pk)',
              },
            },
            {
              Put: {
                TableName: this.table,
                Item: {
                  pk: shopKey(order.slug),
                  sk: idempSk(idempotencyKey),
                  orderId: order.orderId,
                  ttl: order.ttl,
                },
                ConditionExpression: 'attribute_not_exists(pk)',
              },
            },
          ],
        }),
      )
      return { created: true, order }
    } catch (e) {
      if (errorName(e) === 'TransactionCanceledException') {
        const reasons = (e as { CancellationReasons?: { Code?: string }[] }).CancellationReasons
        // Treat as lost race or retry only when a condition failed. Other causes surface as errors.
        if (!reasons || reasons.some((r) => r?.Code === 'ConditionalCheckFailed')) {
          return { created: false }
        }
      }
      throw e
    }
  }

  /** GetItem on the idempotency item, then GetItem on the order it points to (Requirement 5.18). */
  async getOrderByClientRequestId(
    slug: string,
    clientRequestId: string,
  ): Promise<StoredOrder | undefined> {
    const idem = await this.doc.send(
      new GetCommand({
        TableName: this.table,
        Key: { pk: shopKey(slug), sk: idempSk(clientRequestId) },
        ConsistentRead: true,
      }),
    )
    const orderId = idem.Item?.orderId
    if (typeof orderId !== 'string') return undefined
    return this.getOrder(slug, orderId)
  }

  async getOrder(slug: string, orderId: string): Promise<StoredOrder | undefined> {
    const res = await this.doc.send(
      new GetCommand({
        TableName: this.table,
        Key: { pk: shopKey(slug), sk: orderSk(orderId) },
        ConsistentRead: true,
      }),
    )
    return res.Item ? (stripKeys(res.Item) as unknown as StoredOrder) : undefined
  }

  async listOrders(slug: string, since?: string): Promise<StoredOrder[]> {
    const out: StoredOrder[] = []
    let startKey: Record<string, unknown> | undefined
    do {
      const res = await this.doc.send(
        new QueryCommand({
          TableName: this.table,
          KeyConditionExpression: 'pk = :pk AND begins_with(sk, :prefix)',
          ...(since !== undefined ? { FilterExpression: 'updatedAt > :since' } : {}),
          ExpressionAttributeValues: {
            ':pk': shopKey(slug),
            ':prefix': 'ORDER#',
            ...(since !== undefined ? { ':since': since } : {}),
          },
          ConsistentRead: true,
          ExclusiveStartKey: startKey,
        }),
      )
      for (const item of res.Items ?? []) out.push(stripKeys(item) as unknown as StoredOrder)
      startKey = res.LastEvaluatedKey
    } while (startKey)
    return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  }

  /** One GetItem on the `CHANGED` marker item. No Order item is read (Requirement 11.3). */
  async getOrdersChangedAt(slug: string): Promise<string | undefined> {
    const res = await this.doc.send(
      new GetCommand({ TableName: this.table, Key: { pk: shopKey(slug), sk: CHANGED_SK }, ConsistentRead: true }),
    )
    const at = res.Item?.at
    return typeof at === 'string' ? at : undefined
  }

  /** Raises the marker only; a later or equal stored value is left alone. */
  async touchOrdersChangedAt(slug: string, at: string): Promise<void> {
    try {
      await this.doc.send(
        new UpdateCommand({
          TableName: this.table,
          Key: { pk: shopKey(slug), sk: CHANGED_SK },
          UpdateExpression: 'SET #at = :at',
          ConditionExpression: 'attribute_not_exists(#at) OR #at < :at',
          ExpressionAttributeNames: { '#at': 'at' },
          ExpressionAttributeValues: { ':at': at },
        }),
      )
    } catch (e) {
      if (errorName(e) === 'ConditionalCheckFailedException') return
      throw e
    }
  }

  /** UpdateItem conditioned on the current status. A failed condition returns `{ ok: false }`. */
  async conditionalUpdateStatus(
    slug: string,
    orderId: string,
    expected: OrderStatus,
    next: OrderStatus,
    now: string,
  ): Promise<{ ok: true; order: StoredOrder } | { ok: false }> {
    try {
      const res = await this.doc.send(
        new UpdateCommand({
          TableName: this.table,
          Key: { pk: shopKey(slug), sk: orderSk(orderId) },
          UpdateExpression: 'SET #status = :next, updatedAt = :now',
          ConditionExpression: 'attribute_exists(pk) AND #status = :expected',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: { ':next': next, ':now': now, ':expected': expected },
          ReturnValues: 'ALL_NEW',
        }),
      )
      return { ok: true, order: stripKeys(res.Attributes ?? {}) as unknown as StoredOrder }
    } catch (e) {
      if (errorName(e) === 'ConditionalCheckFailedException') return { ok: false }
      throw e
    }
  }

  /** Image_Item beside META and ORDER# rows: sk `IMAGE#<imageId>`, bytes as a Binary attribute. */
  async putImageItem(slug: string, imageId: string, item: ImageItem): Promise<void> {
    await this.doc.send(
      new PutCommand({
        TableName: this.table,
        Item: { pk: shopKey(slug), sk: imageSk(imageId), ...item },
      }),
    )
  }

  async getImageItem(slug: string, imageId: string): Promise<ImageItem | undefined> {
    const res = await this.doc.send(
      new GetCommand({
        TableName: this.table,
        Key: { pk: shopKey(slug), sk: imageSk(imageId) },
        ConsistentRead: true,
      }),
    )
    if (!res.Item) return undefined
    const { bytes, mimeType, byteSize, createdAt } = res.Item as Item
    return {
      bytes: new Uint8Array(bytes as Uint8Array),
      mimeType: String(mimeType),
      byteSize: Number(byteSize),
      createdAt: String(createdAt),
    }
  }

  async deleteImageItem(slug: string, imageId: string): Promise<void> {
    await this.doc.send(
      new DeleteCommand({ TableName: this.table, Key: { pk: shopKey(slug), sk: imageSk(imageId) } }),
    )
  }

  async countImageItems(slug: string): Promise<number> {
    let total = 0
    let startKey: Record<string, unknown> | undefined
    do {
      const res = await this.doc.send(
        new QueryCommand({
          TableName: this.table,
          KeyConditionExpression: 'pk = :pk AND begins_with(sk, :prefix)',
          ExpressionAttributeValues: { ':pk': shopKey(slug), ':prefix': 'IMAGE#' },
          Select: 'COUNT',
          ConsistentRead: true,
          ExclusiveStartKey: startKey,
        }),
      )
      total += res.Count ?? 0
      startKey = res.LastEvaluatedKey
    } while (startKey)
    return total
  }

  async deleteAllImageItems(slug: string): Promise<void> {
    let startKey: Record<string, unknown> | undefined
    do {
      const res = await this.doc.send(
        new QueryCommand({
          TableName: this.table,
          KeyConditionExpression: 'pk = :pk AND begins_with(sk, :prefix)',
          ExpressionAttributeValues: { ':pk': shopKey(slug), ':prefix': 'IMAGE#' },
          ProjectionExpression: 'pk, sk',
          ConsistentRead: true,
          ExclusiveStartKey: startKey,
        }),
      )
      for (const item of res.Items ?? []) {
        await this.doc.send(
          new DeleteCommand({ TableName: this.table, Key: { pk: item.pk, sk: item.sk } }),
        )
      }
      startKey = res.LastEvaluatedKey
    } while (startKey)
  }

  /**
   * One TransactWriteItems with two conditional counter updates (device, then total). A failed
   * condition cancels both, so a refused publish takes no slot.
   */
  async reserveLiveShop(
    deviceHash: string,
    deviceMax: number,
    totalMax: number,
  ): Promise<'ok' | 'device_full' | 'total_full'> {
    const take = (pk: string, max: number) => ({
      Update: {
        TableName: this.table,
        Key: { pk, sk: 'COUNT' },
        UpdateExpression: 'ADD #n :one',
        ConditionExpression: 'attribute_not_exists(#n) OR #n < :max',
        ExpressionAttributeNames: { '#n': 'n' },
        ExpressionAttributeValues: { ':one': 1, ':max': max },
      },
    })
    try {
      await this.doc.send(
        new TransactWriteCommand({
          TransactItems: [take(`LIVE#DEVICE#${deviceHash}`, deviceMax), take('LIVE#TOTAL', totalMax)],
        }),
      )
      return 'ok'
    } catch (e) {
      if (errorName(e) === 'TransactionCanceledException') {
        const reasons = (e as { CancellationReasons?: { Code?: string }[] }).CancellationReasons
        if (reasons?.[0]?.Code === 'ConditionalCheckFailed') return 'device_full'
        if (reasons?.[1]?.Code === 'ConditionalCheckFailed') return 'total_full'
      }
      throw e
    }
  }
  /** Decrements both counters together, only while both are above zero. */
  async releaseLiveShop(deviceHash: string): Promise<void> {
    const give = (pk: string) => ({
      Update: {
        TableName: this.table,
        Key: { pk, sk: 'COUNT' },
        UpdateExpression: 'ADD #n :minus',
        ConditionExpression: '#n > :zero',
        ExpressionAttributeNames: { '#n': 'n' },
        ExpressionAttributeValues: { ':minus': -1, ':zero': 0 },
      },
    })
    try {
      await this.doc.send(
        new TransactWriteCommand({
          TransactItems: [give(`LIVE#DEVICE#${deviceHash}`), give('LIVE#TOTAL')],
        }),
      )
    } catch (e) {
      if (errorName(e) === 'TransactionCanceledException') return
      throw e
    }
  }
  async incrementCounter(key: string, windowKey: string, ttl: number): Promise<number> {
    return this.increment(`RATE#${key}`, `WINDOW#${windowKey}`, ttl)
  }

  /** Daily AI counter: pk `AIQUOTA`, sk `DAY#<yyyy-mm-dd>`. */
  async incrementAiQuota(day: string, ttl: number): Promise<number> {
    return this.increment('AIQUOTA', `DAY#${day}`, ttl)
  }

  private async increment(pk: string, sk: string, ttl: number): Promise<number> {
    const res = await this.doc.send(
      new UpdateCommand({
        TableName: this.table,
        Key: { pk, sk },
        UpdateExpression: 'ADD #count :one SET #ttl = :ttl',
        ExpressionAttributeNames: { '#count': 'count', '#ttl': 'ttl' },
        ExpressionAttributeValues: { ':one': 1, ':ttl': ttl },
        ReturnValues: 'UPDATED_NEW',
      }),
    )
    return Number(res.Attributes?.count ?? 0)
  }
}
