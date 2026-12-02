export interface ChatMessage {
  id: string
  role: 'user' | 'ai'
  text: string
  timestamp: number
}

export interface ChatMessageProps {
  message: ChatMessage
}

/** Single chat bubble: user right-aligned, AI left-aligned (REQ-5.2, 5.3, 5.8). */
export function ChatMessage({ message }: ChatMessageProps) {
  const isUser = message.role === 'user'
  return (
    <div
      className="retro-card"
      data-role={message.role}
      style={{
        border: '2px solid #000',
        boxShadow: '3px 3px 0 #000',
        borderRadius: 0,
        maxWidth: '85%',
        width: 'fit-content',
        padding: '8px 12px',
        marginBottom: 8,
        marginLeft: isUser ? 'auto' : undefined,
        marginRight: isUser ? undefined : 'auto',
      }}
    >
      <div style={{ fontFamily: 'var(--font-pixel)', fontSize: '0.75rem', marginBottom: 4 }}>
        {isUser ? 'You' : 'AI'}
      </div>
      <div
        style={{
          fontFamily: 'var(--font-body)',
          fontSize: '1rem',
          whiteSpace: 'pre-wrap',
          overflowWrap: 'anywhere',
        }}
      >
        {message.text}
      </div>
    </div>
  )
}
