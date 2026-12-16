import { api } from '../api';
import { Band, Crumbs, st, Tail, useTitle } from '../components/ui';
import { useLang } from '../i18n';
import { useHealth } from '../lib/hooks';

type Bi = { en: string; zh: string };
const b = (en: string, zh: string): Bi => ({ en, zh });

const SERVICES: { id: string; name: string; port: number; store: Bi; role: Bi; points: Bi[] }[] = [
  {
    id: 'gateway', name: 'API gateway', port: 4000, store: b('stateless', '无状态'),
    role: b('One public origin in front of every service.', '所有服务前面唯一的公开入口。'),
    points: [
      b('Reverse proxy per service, request-id propagation, CORS, rate limits', '按服务反向代理、请求 ID 透传、CORS、限流'),
      b('Backend-for-frontend: /discover and /insights combine content + progress', 'BFF 聚合：/discover 和 /insights 组合内容与进度服务'),
      b('Circuit breakers and graceful degradation when progress is down', '熔断器；进度服务挂掉时优雅降级'),
      b('Aggregated /health and OpenAPI docs at /api/docs', '汇总 /health，OpenAPI 文档在 /api/docs'),
      b('Starts the OpenTelemetry trace that follows a request into every service, MongoDB and across NATS; Prometheus metrics everywhere', '发起 OpenTelemetry 链路追踪，一路跟进各服务、MongoDB 并穿过 NATS 事件；所有服务都有 Prometheus 指标'),
    ],
  },
  {
    id: 'content', name: 'Content service', port: 4001, store: b('MongoDB · bts_content', 'MongoDB · bts_content'),
    role: b('Owns fields, topics and situations, with the evidence behind each point.', '拥有领域、主题和场景，以及每条信息背后的出处与核验记录。'),
    points: [
      b('Aggregation pipelines: $unwind/$lookup for Things A–Z and the standards index', '聚合管道：物品索引和标准索引用 $unwind / $lookup'),
      b('Pinyin collation sorts Chinese things in MongoDB', '中文物品在 MongoDB 里按拼音排序规则排序'),
      b('ETag + If-None-Match on catalog and snapshot', '目录和快照支持 ETag / If-None-Match'),
      b('Writes check tokens against the identity service’s public keys and publish content.topic.* events', '写接口用身份服务的公钥校验令牌，写入后发布 content.topic.* 事件'),
      b('Every save is a revision: who, when, why and what changed; If-Match stops lost updates; any version can be restored', '每次保存都是一个版本：谁、何时、为什么、改了什么；If-Match 防止覆盖别人的修改；任何版本都能恢复'),
    ],
  },
  {
    id: 'search', name: 'Search service', port: 4002, store: b('in-memory index', '内存索引'),
    role: b('Owns the search read model; no database of its own.', '拥有搜索读模型，自己不带数据库。'),
    points: [
      b('Builds en + zh indexes from the content snapshot', '用内容快照构建中英文两套索引'),
      b('Rebuilds on content events (eventual consistency), atomic swap', '收到内容事件就重建（最终一致），原子切换'),
      b('Chinese word segmentation with Intl.Segmenter, fuzzy English', 'Intl.Segmenter 中文分词，英文模糊匹配'),
      b('Conditional polling as a safety net for missed events', '条件轮询兜底，防止漏掉事件'),
    ],
  },
  {
    id: 'identity', name: 'Identity service', port: 4004, store: b('MongoDB · bts_identity', 'MongoDB · bts_identity'),
    role: b('Owns users, passwords and the signing key; the only service that can issue a token.', '拥有用户、密码和签名密钥；只有它能签发令牌。'),
    points: [
      b('scrypt password hashes; same answer and timing for unknown emails and wrong passwords', '密码用 scrypt 加盐哈希；邮箱不存在和密码错误的回答与耗时一样'),
      b('Locks an account for 15 minutes after 5 failures; the gateway allows 10 logins a minute per address', '连续输错 5 次锁 15 分钟；网关限制每个地址每分钟 10 次登录'),
      b('ES256 tokens; other services verify with its JWKS and can never mint one', 'ES256 签名令牌；其他服务只用它公布的公钥校验，自己签不出令牌'),
      b('Admin and editor roles; the last active admin can’t be demoted or disabled', '管理员和编辑两种角色；最后一个管理员不能被降级或停用'),
    ],
  },
  {
    id: 'progress', name: 'Progress service', port: 4003, store: b('MongoDB · bts_progress', 'MongoDB · bts_progress'),
    role: b('Anonymous reading progress: which hidden points a visitor uncovered.', '匿名阅读进度：访客揭开了哪些隐藏信息。'),
    points: [
      b('Idempotent $addToSet writes; batched from the browser', '$addToSet 幂等写入，浏览器端批量提交'),
      b('Most-uncovered ranking via aggregation', '用聚合统计“最多人揭开”的排名'),
      b('Random UUID per browser, TTL index, DELETE to forget', '每个浏览器一个随机 UUID，TTL 索引过期，DELETE 可删除'),
    ],
  },
];

const STACK = ['MongoDB 7', 'Express 5', 'React 19', 'Node.js 22+', 'TypeScript', 'NATS', 'zod', 'TanStack Query', 'React Router 7', 'Vite', 'SSG + hydration', 'OpenTelemetry', 'Prometheus', 'Grafana', 'Jaeger', 'Vitest + Supertest', 'Tesseract.js (WebAssembly)', 'Service worker / PWA', 'ES256 JWT + JWKS', 'scrypt', 'Playwright + axe', 'Lighthouse CI', 'Docker Compose', 'GitHub Actions'];

function Diagram() {
  const box = (x: number, y: number, w: number, h: number, title: string, sub: string, cls = '') => (
    <g className={`nd ${cls}`}>
      <rect x={x} y={y} width={w} height={h} rx={14} />
      <text x={x + w / 2} y={y + h / 2 - 4} textAnchor="middle" className="t1">{title}</text>
      <text x={x + w / 2} y={y + h / 2 + 15} textAnchor="middle" className="t2">{sub}</text>
    </g>
  );
  return (
    <svg className="archsvg" viewBox="0 0 860 470" role="img" aria-label="Browser → gateway → content, search, progress and identity services; MongoDB and a NATS event bus">
      <defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" /></marker></defs>
      {box(300, 14, 260, 60, 'React SPA', 'Vite · React Router · TanStack Query', 'web')}
      {box(300, 118, 260, 66, 'API gateway :4000', 'proxy · rate limit · BFF · breakers', 'gw')}
      {box(15, 250, 195, 66, 'content :4001', 'Mongoose · revisions', 'svc')}
      {box(225, 250, 195, 66, 'search :4002', 'MiniSearch · zh segmenter', 'svc')}
      {box(435, 250, 195, 66, 'progress :4003', 'Express · Mongoose', 'svc')}
      {box(645, 250, 200, 66, 'identity :4004', 'users · login · ES256 keys', 'svc')}
      {box(15, 380, 195, 56, 'MongoDB', 'bts_content', 'db')}
      {box(435, 380, 195, 56, 'MongoDB', 'bts_progress', 'db')}
      {box(645, 380, 200, 56, 'MongoDB', 'bts_identity', 'db')}
      <g className="bus"><rect x={222} y={372} width={200} height={72} rx={36} /><text x={322} y={404} textAnchor="middle" className="t1">NATS</text><text x={322} y={424} textAnchor="middle" className="t2">content.topic.*</text></g>
      <g className="ln">
        <path d="M430 74V114" markerEnd="url(#ah)" />
        <path d="M360 184L112 246" markerEnd="url(#ah)" /><path d="M400 184L322 246" markerEnd="url(#ah)" /><path d="M460 184L532 246" markerEnd="url(#ah)" /><path d="M500 184L745 246" markerEnd="url(#ah)" />
        <path d="M112 316V376" markerEnd="url(#ah)" /><path d="M532 316V376" markerEnd="url(#ah)" /><path d="M745 316V376" markerEnd="url(#ah)" />
      </g>
      <g className="ln ev">
        <path d="M180 316C200 360 205 385 220 398" markerEnd="url(#ah)" />
        <path d="M322 370V320" markerEnd="url(#ah)" />
        <path d="M800 248C800 130 720 96 610 96L250 96C120 96 60 160 60 244" strokeDasharray="4 4" markerEnd="url(#ah)" />
        <path d="M422 400C480 380 500 260 505 188" markerEnd="url(#ah)" />
      </g>
      <text x={188} y={360} className="t3">publish</text><text x={330} y={350} className="t3">rebuild</text><text x={610} y={88} className="t3">public keys (JWKS)</text><text x={455} y={350} className="t3">invalidate</text>
    </svg>
  );
}

export function Architecture() {
  const { lang } = useLang();
  const z = lang === 'zh';
  const live = api.mode === 'live';
  const { data: health } = useHealth(true);
  useTitle(z ? '技术架构' : 'Architecture');
  const status = (id: string) => (id === 'gateway' ? (health ? 'up' : undefined) : health?.services[id]?.status);

  return (
    <>
      <Band className="zs">
        <Crumbs trail={[[z ? '技术架构' : 'Architecture']]} />
        <h1>{z ? '它是怎么搭起来的' : 'How it’s built'}</h1>
        <p className="lede">{z
          ? 'MERN 技术栈拆成微服务：React 前端 → API 网关 → 三个各自拥有数据的 Express 服务，用 MongoDB 存储、NATS 传递事件。同一套 TypeScript 领域代码和搜索引擎，既跑在服务里，也能在没有后端的 GitHub Pages 上直接跑在浏览器里。'
          : 'The MERN stack, split into microservices: a React front end → an API gateway → three Express services that each own their data, stored in MongoDB and connected by NATS events. The same TypeScript domain and search code runs inside the services and, on backend-less GitHub Pages, directly in your browser.'}</p>
        <div className={`modebar ${live ? 'on' : ''}`}>
          <b>{live ? (z ? '在线模式' : 'Live mode') : (z ? '静态模式' : 'Static mode')}</b>
          <span>{live
            ? (z ? '这个页面正通过网关调用各个微服务，下面的状态每 5 秒刷新一次。' : 'This page is talking to the microservices through the gateway; status below refreshes every 5 s.')
            : (z ? '你正在看 GitHub Pages 版本：没有服务器，每个页面在构建时预渲染成 HTML，再由 React 接管；数据来自构建时导出的快照，搜索在浏览器里运行。用 docker compose up 可以在本地跑完整的微服务版本。' : 'You’re on the GitHub Pages build: no server. Every page is prerendered to HTML at build time and then hydrated by React; data comes from a snapshot exported at build time and search runs in your browser. Run docker compose up for the full microservices stack.')}</span>
          {live && health && <span className="pill">{`bus: ${health.bus} · breakers: ${Object.entries(health.breakers).map(([k, v]) => `${k} ${v}`).join(', ')}`}</span>}
        </div>
      </Band>
      <Band className="zr" style={{ paddingTop: 8 }}>
        <div className="card archcard" tabIndex={0} role="region" aria-label={z ? '架构图' : 'Architecture diagram'}><Diagram /></div>
        <div className="svcs st">
          {SERVICES.map((s, i) => {
            const stt = live ? status(s.id) : undefined;
            return (
              <article className="svc glass" key={s.id} style={st(i)}>
                <header>
                  <h3>{s.name}</h3>
                  <span className={`dot ${stt ?? 'na'}`} title={stt ?? 'static'}>{stt ? `${stt}${health?.services[s.id] ? ` · ${health.services[s.id].ms} ms` : ''}` : `:${s.port}`}</span>
                </header>
                <p className="store">{s.store[lang]}</p>
                <p>{s.role[lang]}</p>
                <ul>{s.points.map((p) => <li key={p.en}>{p[lang]}</li>)}</ul>
              </article>
            );
          })}
        </div>
        <div className="sheet" style={{ marginTop: 36 }}>
          <section className="sec">
            <h2>{z ? '技术栈' : 'Stack'}</h2>
            <div className="ticker" style={{ flexWrap: 'wrap' }}>{STACK.map((s) => <span className="chip" key={s}>{s}</span>)}</div>
          </section>
          <section className="sec">
            <h2>{z ? '扫一张标签时发生了什么' : 'What happens when you scan a label'}</h2>
            <ol className="flow">
              <li>{z ? '照片在浏览器里缩小、转灰度，交给 Web Worker 里的 Tesseract（WebAssembly）。引擎和中英文模型都从本站加载，第一次下载后缓存，照片从不上传。' : 'The photo is shrunk and greyscaled in the browser and handed to Tesseract (WebAssembly) in a Web Worker. The engine and the Chinese and English models load from this site and are cached after the first scan; the photo is never uploaded.'}</li>
              <li>{z ? '识别出的文字先规范化：全角转半角、统一大小写、去掉 OCR 插在汉字之间的空格。' : 'The text is normalised: full-width to half-width, one case, and the spaces OCR puts between Chinese characters removed.'}</li>
              <li>{z ? '每个主题带着一组“标签线索”（正则表达式），每条线索指向回答它的那条隐藏信息。共享包里的 scanLabel 纯函数逐条匹配、按命中数排序，所以在服务里和浏览器里结果一样，也有单元测试。' : 'Each topic carries label cues (regular expressions), each pointing at the hidden point that answers it. scanLabel, a pure function in the shared package, matches and ranks them, so it behaves the same in a service, in the browser and in unit tests.'}</li>
              <li>{z ? 'Service Worker 预缓存应用外壳和内容快照，所以装到主屏幕后，离线也能打开任何页面、扫描标签。' : 'A service worker precaches the app shell and the content snapshot, so once installed to the home screen every page and the scanner work offline.'}</li>
            </ol>
          </section>
          <section className="sec">
            <h2>{z ? '一次写入如何传播' : 'How one edit propagates'}</h2>
            <ol className="flow">
              <li>{z ? '编辑带着 JWT 调用 PUT /api/content/topics/:id，网关做限流后转发。' : 'An editor calls PUT /api/content/topics/:id with a JWT; the gateway rate-limits and forwards it.'}</li>
              <li>{z ? '内容服务用共享的 zod 模型校验、写入 MongoDB，内容版本号（ETag）随之变化。' : 'The content service validates with the shared zod schema and writes to MongoDB; the content version (ETag) changes.'}</li>
              <li>{z ? '它向 NATS 发布 content.topic.upserted。' : 'It publishes content.topic.upserted on NATS.'}</li>
              <li>{z ? '搜索服务合并短时间内的多个事件，用条件请求拉取新快照，在内存里重建索引后原子切换。' : 'The search service debounces events, conditionally fetches the new snapshot, rebuilds its index in memory and swaps it in atomically.'}</li>
              <li>{z ? '网关清空 Discover 用的缓存；浏览器下次请求目录时，ETag 不同，拿到新数据。' : 'The gateway drops its Discover cache; the browser’s next catalog request sees a new ETag and gets fresh data.'}</li>
            </ol>
          </section>
          <section className="sec">
            <h2>{z ? '本地运行' : 'Run it locally'}</h2>
            <pre className="code" tabIndex={0}><code>{`git clone https://github.com/Miller-Lu-622/below-the-surface
cd below-the-surface
docker compose -f infra/docker-compose.yml up --build
# web → http://localhost:8080   API docs → http://localhost:8080/api/docs/`}</code></pre>
          </section>
        </div>
      </Band>
      <Tail />
    </>
  );
}
