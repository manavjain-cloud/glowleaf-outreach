/** Starts the durable timer when needed. A heartbeat row stops more than one running at a time. */
import type { Deps } from "../deps-types";

const STALE_MS = 6 * 60_000;

/** Open invitations plus queued actions: while this is above zero the timer should keep running. */
export async function activeWork(deps: Deps): Promise<number> {
  const r = await deps.db.query<{ n: number }>(
    `select (select count(*) from invitations i join campaigns c on c.id = i.campaign_id where i.final_status is null and c.launched_at > $1)::int
          + (select count(*) from workflow_jobs where status in ('PENDING','RUNNING'))::int as n`,
    [new Date(deps.now().getTime() - 14 * 86_400_000)],
  );
  return Number(r.rows[0].n);
}

export async function tickerHeartbeat(deps: Deps): Promise<void> {
  await deps.db.query(
    `insert into app_settings (key, value, updated_at) values ('ticker', '{}', $1)
     on conflict (key) do update set updated_at = excluded.updated_at`,
    [deps.now()],
  );
}

/** Called when the timer finds nothing left to do, so the next piece of work can start a new one immediately. */
export async function releaseTicker(deps: Deps): Promise<void> {
  await deps.db.query("delete from app_settings where key = 'ticker'");
}

export async function ensureTicker(deps: Deps): Promise<void> {
  // Only on Vercel, and only when the timer can authenticate to the tick endpoint.
  if (!process.env.VERCEL || !deps.env.cronSecret) return;
  try {
    if ((await activeWork(deps)) === 0) return;
    const claimed = await deps.db.query(
      `insert into app_settings (key, value, updated_at) values ('ticker', '{}', $1)
       on conflict (key) do update set updated_at = excluded.updated_at where app_settings.updated_at < $2
       returning key`,
      [deps.now(), new Date(deps.now().getTime() - STALE_MS)],
    );
    if (!claimed.rows.length) return; // a timer is already alive
    const { start } = await import("workflow/api");
    const { outreachTicker } = await import("../../workflows/ticker");
    await start(outreachTicker, []);
  } catch (e) {
    console.error("[ticker] could not start:", (e as Error).message);
  }
}
