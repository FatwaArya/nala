import { createMiddleware } from 'hono/factory'

export const requireOnboarding = createMiddleware(async (c, next) => {
  await next()
})
