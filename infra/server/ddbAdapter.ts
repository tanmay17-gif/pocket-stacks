/**
 * DynamoDB implementation of OrderStoreAdapter (single table, keys pk/sk, TTL attribute `ttl`).
 * Only published storefronts, orders, idempotency items and counters are written (Requirement 9.15).
 * Nothing here logs.
 */
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb'
import type { OrderStatus } from '../../src/storefront/api/contract'
import type {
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
