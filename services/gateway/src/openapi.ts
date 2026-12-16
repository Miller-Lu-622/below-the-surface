/** OpenAPI 3.1 description of the public API (served at /api/openapi.json and /api/docs). */
const lang = { name: 'lang', in: 'query', schema: { type: 'string', enum: ['en', 'zh'], default: 'en' } };
const id = (what: string) => ({ name: 'id', in: 'path', required: true, schema: { type: 'string' }, description: `${what} id (slug)` });
const visitor = { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } };
const ok = (description: string) => ({ 200: { description } });
const ifMatch = { name: 'If-Match', in: 'header', schema: { type: 'string', example: '"3"' }, description: 'The revision you started from; refused with 412 if the topic has moved on' };
const note = { name: 'note', in: 'query', schema: { type: 'string', maxLength: 200 }, description: 'Why: shown in the audit log' };
const rev = { name: 'rev', in: 'path', required: true, schema: { type: 'integer', minimum: 0 } };

export const openapi = {
  openapi: '3.1.0',
  info: {
    title: 'Below the Surface API',
    version: '1.0.0',
    description: 'Public API behind the gateway. Content, search, progress and identity are separate services; /discover, /insights and /health are composed by the gateway. Writes need a token from POST /identity/login, signed by the identity service (ES256) and verified elsewhere with its JWKS.',
  },
  servers: [{ url: '/api' }],
  tags: [
    { name: 'content', description: 'content service · MongoDB' },
    { name: 'search', description: 'search service · in-memory index rebuilt from content events' },
    { name: 'progress', description: 'progress service · MongoDB' },
    { name: 'identity', description: 'identity service · MongoDB · users, login, signing keys' },
    { name: 'gateway', description: 'composed by the gateway' },
  ],
  paths: {
    '/content/catalog': { get: { tags: ['content'], summary: 'Fields, situations, topic cards and totals (ETag-cached)', responses: { ...ok('Catalog'), 304: { description: 'Not modified' } } } },
    '/content/topics': { get: { tags: ['content'], summary: 'Topic cards, filterable', parameters: [{ name: 'field', in: 'query', schema: { type: 'string' } }, { name: 'recent', in: 'query', schema: { type: 'boolean' } }], responses: ok('Topic cards') } },
    '/content/topics/{id}': {
      get: { tags: ['content'], summary: 'One topic with previous/next in its field', parameters: [id('Topic')], responses: { ...ok('Topic'), 404: { description: 'Not found' } } },
      put: { tags: ['content'], summary: 'Create or replace a topic (editor/admin); records a revision and publishes content.topic.upserted', security: [{ bearer: [] }], parameters: [id('Topic'), ifMatch, note], responses: { 200: { description: 'Saved (or unchanged)' }, 201: { description: 'Created' }, 400: { description: 'Validation error' }, 401: { description: 'No token' }, 409: { description: 'A simultaneous save won' }, 412: { description: 'Someone saved since your If-Match revision' } } },
      delete: { tags: ['content'], summary: 'Delete a topic (admin); recorded as a revision, so it can be restored', security: [{ bearer: [] }], parameters: [id('Topic'), ifMatch, note], responses: { 204: { description: 'Deleted' } } },
    },
    '/content/topics/{id}/revisions': { get: { tags: ['content'], summary: 'Audit log of one topic: who changed what, when and why (editor/admin)', security: [{ bearer: [] }], parameters: [id('Topic')], responses: ok('Revisions, newest first') } },
    '/content/topics/{id}/revisions/{rev}': { get: { tags: ['content'], summary: 'One revision, with its changes against the previous one', security: [{ bearer: [] }], parameters: [id('Topic'), rev], responses: ok('Revision and diff') } },
    '/content/topics/{id}/revisions/{rev}/restore': { post: { tags: ['content'], summary: 'Bring an old revision back as a new one', security: [{ bearer: [] }], parameters: [id('Topic'), rev, ifMatch, note], responses: ok('Restored') } },
    '/content/revisions': { get: { tags: ['content'], summary: 'Recent changes across all topics', security: [{ bearer: [] }], parameters: [{ name: 'limit', in: 'query', schema: { type: 'integer', default: 50 } }], responses: ok('Revisions') } },
    '/identity/login': { post: { tags: ['identity'], summary: 'Email + password → 2-hour token (10 attempts/min per address; accounts lock after 5 failures)', requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { email: { type: 'string' }, password: { type: 'string' } } } } } }, responses: { ...ok('Token and user'), 401: { description: 'Wrong email or password' }, 429: { description: 'Locked or rate-limited' } } } },
    '/identity/me': { get: { tags: ['identity'], summary: 'The signed-in user', security: [{ bearer: [] }], responses: ok('User') } },
    '/identity/users': { get: { tags: ['identity'], summary: 'All users (admin)', security: [{ bearer: [] }], responses: ok('Users') }, post: { tags: ['identity'], summary: 'Create a user (admin)', security: [{ bearer: [] }], responses: { 201: { description: 'Created' } } } },
    '/identity/.well-known/jwks.json': { get: { tags: ['identity'], summary: 'Public signing keys (JWKS)', responses: ok('JWKS') } },
    '/content/fields/{id}': { get: { tags: ['content'], summary: 'A field and its topic cards', parameters: [id('Field')], responses: ok('Field') } },
    '/content/situations/{id}': { get: { tags: ['content'], summary: 'A situation and its topics ($lookup)', parameters: [id('Situation')], responses: ok('Situation') } },
    '/content/things': { get: { tags: ['content'], summary: 'Things A–Z (aggregation; zh sorted by pinyin collation)', parameters: [lang], responses: ok('Things') } },
    '/content/standards': { get: { tags: ['content'], summary: 'Standards index (aggregation + $lookup)', parameters: [lang, { name: 'q', in: 'query', schema: { type: 'string' } }], responses: ok('Standards') } },
    '/search': { get: { tags: ['search'], summary: 'Grouped search over things, situations, topics, fields and standards', parameters: [{ name: 'q', in: 'query', schema: { type: 'string' } }, lang], responses: ok('Grouped results') } },
    '/progress/visitors/{id}': {
      get: { tags: ['progress'], summary: 'Hidden points a visitor has uncovered', parameters: [visitor], responses: ok('Progress') },
      delete: { tags: ['progress'], summary: 'Forget a visitor', parameters: [visitor], responses: { 204: { description: 'Forgotten' } } },
    },
    '/progress/visitors/{id}/seen': { post: { tags: ['progress'], summary: 'Record uncovered points (idempotent)', parameters: [visitor], requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { keys: { type: 'array', items: { type: 'string', example: 'nasal-rinse:0' } } } } } } }, responses: ok('New count') } },
    '/discover': { get: { tags: ['gateway'], summary: 'A random hidden point this visitor has not uncovered (content + progress)', parameters: [{ name: 'visitor', in: 'query', schema: { type: 'string', format: 'uuid' } }, lang, { name: 'avoid', in: 'query', schema: { type: 'string' } }], responses: ok('One hidden point') } },
    '/insights/top': { get: { tags: ['gateway'], summary: 'Most-uncovered hidden points across readers (progress + content)', parameters: [lang], responses: ok('Ranking') } },
    '/health': { get: { tags: ['gateway'], summary: 'Readiness of every downstream service', responses: { ...ok('All up'), 503: { description: 'Something is down' } } } },
  },
  components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } } },
};
