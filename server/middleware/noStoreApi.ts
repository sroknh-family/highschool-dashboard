export default defineEventHandler((event) => {
  if (event.path.startsWith('/api/')) {
    setHeader(event, 'Cache-Control', 'no-store')
  }
})
