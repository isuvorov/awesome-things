/**
 * Things Cloud — the sync server behind every Things app. It has no public API: this is the
 * protocol the apps speak, as reverse-engineered by nicolai86/things-cloud-sdk and kept alive by
 * arthursoares/things-cloud-sdk and wbopan/things-cloud-mcp (all MIT).
 *
 *   GET  /version/1/account/{email}               Authorization: Password … → history-key
 *   GET  /version/1/history/{key}                 head index + schema
 *   GET  /version/1/history/{key}/items?start-index=N   one page of the event log
 *   POST /version/1/history/{key}/commit?ancestor-index=N   append one batch of events
 *
 * The account is an append-only event log; a commit only lands on top of the head it names,
 * anything else is `409` and has to be re-based on a fresh sync.
 */
export const CLOUD_ENDPOINT = 'https://cloud.culturedcode.com';

/** The newest log schema this code understands. A newer one is refused, never guessed at. */
export const SUPPORTED_SCHEMA = 301;

const USER_AGENT = 'ThingsMac/32209501';
const CLIENT_INFO = btoa(
  JSON.stringify({
    dm: 'MacBookPro18,3',
    lr: 'US',
    nf: true,
    nk: true,
    nn: 'ThingsMac',
    nv: '32209501',
    on: 'macOS',
    ov: '15.7.3',
    pl: 'en-US',
    ul: 'en-Latn-US',
  }),
);
const APP_ID = 'com.culturedcode.ThingsMac';
const APP_INSTANCE = `${'0'.repeat(63)}-${APP_ID}-${'0'.repeat(63)}`;

/** One event of the log: `t` 0 create · 1 modify · 2 delete, `e` the entity kind, `p` the fields. */
export interface RawItem {
  uuid: string;
  t: number;
  e: string;
  p: Record<string, unknown> | null;
}

export class CloudError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CloudError';
  }
}

export class CloudHttpError extends CloudError {
  constructor(
    public status: number,
    what: string,
    detail: string,
  ) {
    super(`Things Cloud ${what}: HTTP ${status}${detail ? ` (${detail})` : ''}`);
    this.name = 'CloudHttpError';
  }
}

/**
 * The commit was sent but its outcome is unknown (timeout, garbled answer). Never resend
 * blindly — the session reads the log to find out whether the events are already there.
 */
export class CommitUncertainError extends CloudError {
  constructor(cause: string) {
    super(`Things Cloud commit outcome is uncertain: ${cause}`);
    this.name = 'CommitUncertainError';
  }
}

export interface ItemsPage {
  items: RawItem[];
  /** Where the next page starts. One log index is one commit, however many entities it holds. */
  next: number;
  /** Index of the newest commit on the server. */
  current: number;
  schema: number;
}

export interface CloudClientOptions {
  endpoint?: string;
  fetch?: typeof fetch;
  /** Gap between requests. Things Cloud answers bursts with 429 AbusePrevention. */
  minIntervalMs?: number;
  timeoutMs?: number;
}

const intOr0 = (v: unknown) => (Number.isInteger(v) ? (v as number) : 0);

export class ThingsCloudClient {
  private readonly endpoint: string;
  private readonly fetchFn: typeof fetch;
  private readonly minIntervalMs: number;
  private readonly timeoutMs: number;
  private nextAt = 0;

  constructor(
    public readonly email: string,
    private readonly password: string,
    options: CloudClientOptions = {},
  ) {
    this.endpoint = options.endpoint ?? CLOUD_ENDPOINT;
    this.fetchFn = options.fetch ?? fetch;
    this.minIntervalMs = options.minIntervalMs ?? 1000;
    this.timeoutMs = options.timeoutMs ?? 30_000;
  }

  private async request(
    method: 'GET' | 'POST',
    path: string,
    init: { query?: Record<string, string>; headers?: Record<string, string>; body?: string } = {},
  ): Promise<Response> {
    const url = new URL(this.endpoint + path);
    for (const [k, v] of Object.entries(init.query ?? {})) url.searchParams.set(k, v);
    const headers: Record<string, string> = {
      'User-Agent': USER_AGENT,
      Accept: 'application/json',
      'Accept-Charset': 'UTF-8',
      'Accept-Language': 'en-US,en;q=0.9',
      'Things-Client-Info': CLIENT_INFO,
      ...init.headers,
    };
    if (method === 'POST') headers['Content-Type'] = 'application/json; charset=UTF-8';

    // Reads may back off and retry on 429; a commit never does — the caller decides.
    for (let attempt = 0; ; attempt++) {
      const wait = this.nextAt - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      this.nextAt = Date.now() + this.minIntervalMs;
      const res = await this.fetchFn(url.toString(), {
        method,
        headers,
        body: init.body,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (res.status !== 429 || method !== 'GET' || attempt >= 3) return res;
      const after = Number(res.headers.get('Retry-After'));
      const delay =
        Number.isFinite(after) && after > 0 ? Math.min(after, 10) * 1000 : 2000 * 2 ** attempt;
      await res.body?.cancel();
      this.nextAt = Date.now() + delay;
    }
  }

  private async fail(res: Response, what: string): Promise<never> {
    await res.body?.cancel();
    if (res.status === 401) {
      throw new CloudHttpError(401, what, 'wrong Things Cloud email or password');
    }
    throw new CloudHttpError(res.status, what, res.headers.get('Things-Response') ?? '');
  }

  /** Checks the credentials and returns the key of the account's history. */
  async verify(): Promise<string> {
    const res = await this.request('GET', `/version/1/account/${encodeURIComponent(this.email)}`, {
      headers: { Authorization: `Password ${this.password}` },
    });
    if (res.status === 404) {
      await res.body?.cancel();
      throw new CloudHttpError(404, 'login', `no Things Cloud account for ${this.email}`);
    }
    if (res.status !== 200) return this.fail(res, 'login');
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const key = body['history-key'];
    if (typeof key !== 'string' || !key) throw new CloudError('Things Cloud login: no history key');
    return key;
  }

  async head(historyKey: string): Promise<{ head: number; schema: number }> {
    const res = await this.request('GET', `/version/1/history/${historyKey}`);
    if (res.status !== 200) return this.fail(res, 'history');
    const body = (await res.json()) as Record<string, unknown>;
    return {
      head: intOr0(body['latest-server-index']),
      schema: intOr0(body['latest-schema-version']),
    };
  }

  /** One page of the log starting at `start`. Every event is validated before it is trusted. */
  async items(historyKey: string, start: number): Promise<ItemsPage> {
    const res = await this.request('GET', `/version/1/history/${historyKey}/items`, {
      query: { 'start-index': String(start) },
    });
    if (res.status !== 200) return this.fail(res, 'items');
    const body = (await res.json()) as Record<string, unknown>;
    const pages = body.items ?? [];
    if (!Array.isArray(pages)) throw new CloudError('Things Cloud items: malformed page');
    const schema = intOr0(body.schema) || intOr0(body['latest-schema-version']);
    if (schema > SUPPORTED_SCHEMA) {
      throw new CloudError(
        `Things Cloud schema ${schema} is newer than this version understands (${SUPPORTED_SCHEMA}) — update awesome-things`,
      );
    }
    const current = intOr0(body['current-item-index']);
    if (current < start) {
      throw new CloudHttpError(404, 'items', `cursor regressed from ${start} to ${current}`);
    }
    if (pages.length === 0 && start < current) {
      throw new CloudError(`Things Cloud items: no progress at index ${start} of ${current}`);
    }

    const items: RawItem[] = [];
    for (const page of pages) {
      if (!page || typeof page !== 'object' || Array.isArray(page)) {
        throw new CloudError('Things Cloud items: malformed entry');
      }
      for (const [uuid, raw] of Object.entries(page as Record<string, unknown>)) {
        const it = raw as Record<string, unknown> | null;
        if (!it || typeof it !== 'object')
          throw new CloudError(`Things Cloud item ${uuid}: not an object`);
        const e = it.e ?? '';
        const t = it.t ?? 0;
        if (typeof e !== 'string' || !Number.isInteger(t)) {
          throw new CloudError(`Things Cloud item ${uuid}: malformed envelope`);
        }
        const p = it.p && typeof it.p === 'object' ? (it.p as Record<string, unknown>) : null;
        items.push({ uuid, t: t as number, e, p });
      }
    }
    return { items, next: start + pages.length, current, schema };
  }

  /** Appends one batch of events on top of `ancestor`. Returns the new head index. */
  async commit(historyKey: string, ancestor: number, items: RawItem[]): Promise<number> {
    if (items.length === 0) throw new CloudError('Things Cloud commit: nothing to write');
    const body: Record<string, { t: number; e: string; p: unknown }> = {};
    for (const it of items) {
      if (body[it.uuid]) throw new CloudError(`Things Cloud commit: duplicate id ${it.uuid}`);
      body[it.uuid] = { t: it.t, e: it.e, p: it.p ?? {} };
    }

    let res: Response;
    try {
      res = await this.request('POST', `/version/1/history/${historyKey}/commit`, {
        query: { 'ancestor-index': String(ancestor), _cnt: '1' },
        headers: {
          Schema: String(SUPPORTED_SCHEMA),
          'Push-Priority': '5',
          'App-Instance-Id': APP_INSTANCE,
          'App-Id': APP_ID,
        },
        body: JSON.stringify(body),
      });
    } catch (err) {
      throw new CommitUncertainError(String(err));
    }
    if (res.status !== 200) return this.fail(res, 'commit');

    let answer: Record<string, unknown>;
    try {
      answer = (await res.json()) as Record<string, unknown>;
    } catch (err) {
      throw new CommitUncertainError(`unreadable answer: ${err}`);
    }
    const head = answer['server-head-index'];
    if (head !== ancestor + 1) {
      throw new CommitUncertainError(`server head ${String(head)} after ancestor ${ancestor}`);
    }
    return head;
  }
}
