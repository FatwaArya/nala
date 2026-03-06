type LogContext = Record<string, unknown>

const format = (level: string, message: string, context?: LogContext) => {
  const entry: Record<string, unknown> = {
    level,
    message,
    timestamp: new Date().toISOString(),
    ...context,
  }
  return JSON.stringify(entry)
}

export const logger = {
  debug: (message: string, context?: LogContext) =>
    console.debug(format('debug', message, context)),
  info: (message: string, context?: LogContext) =>
    console.info(format('info', message, context)),
  warn: (message: string, context?: LogContext) =>
    console.warn(format('warn', message, context)),
  error: (message: string, context?: LogContext) =>
    console.error(format('error', message, context)),
}
