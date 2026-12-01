import { CheckCircle2, CircleDashed, XCircle } from "lucide-react";
import { getDeps } from "@/server/deps";
import { getReadiness, getOperational } from "@/server/readiness";
import { Card, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/app/page-header";
import { ProcessNowButton } from "@/components/app/small-forms";
import { GeminiAckForm, GeneralForm, IntegrationTests, LiveSendingForm, TimingForm } from "./forms";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const deps = await getDeps();
  const [{ checks, settings, liveReady }, op] = await Promise.all([getReadiness(deps), getOperational(deps)]);
  const appUrl = deps.env.appUrl;
  return (
    <div className="space-y-8">
      <PageHeader label="Configuration" title="Settings" description="Policies the brief leaves open are configured here, never assumed. Running campaigns keep the policy snapshot they were launched with." />

      <Card>
        <CardHeader label="Integration & readiness" title={liveReady ? "Ready for live sending" : "Demo-ready · live sending not yet possible"} action={<Badge tone={deps.env.demoMode ? "info" : "red"}>{deps.env.demoMode ? "Server in demo mode" : "Server allows live mode"}</Badge>} />
        <ul className="grid gap-2 md:grid-cols-2">
          {checks.map((c) => (
            <li key={c.id} className="flex gap-3 rounded-xl border border-line bg-bg/40 p-3">
              {c.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-accent" /> : c.scope === "live" ? <CircleDashed className="mt-0.5 h-4 w-4 shrink-0 text-amber" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />}
              <div className="min-w-0">
                <div className="text-sm font-medium">{c.label} <span className="ml-1 text-[10px] uppercase tracking-[0.16em] text-muted">{c.scope === "live" ? "live" : "core"}</span></div>
                <div className="break-words text-xs text-muted">{c.detail}</div>
              </div>
            </li>
          ))}
        </ul>
        <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-line pt-5">
          <IntegrationTests />
          <span className="text-xs text-muted">Workflow: {op.pendingJobs} scheduled · {op.overdueJobs} overdue · {op.failedEmails} failed emails</span>
          <ProcessNowButton />
        </div>
      </Card>

      <div className="grid gap-3 xl:grid-cols-2">
        <Card>
          <CardHeader label="Required before launch" title="Reply & reminder timing" />
          <p className="mb-4 text-sm text-muted">The brief says one reminder, then no response — but not how long to wait. Choose both waits explicitly.</p>
          <TimingForm initial={settings.timing} />
        </Card>
        <Card>
          <CardHeader label="Policies & identity" title="General" />
          <GeneralForm s={{ feeCurrency: settings.feeCurrency, fromName: settings.sender.fromName, fromEmail: settings.sender.fromEmail, inboundDomain: settings.sender.inboundDomain, dailySendCap: settings.dailySendCap, escalationSubjectPolicy: settings.escalationSubjectPolicy, lowerFeePolicy: settings.lowerFeePolicy, confidenceThreshold: settings.ai.confidenceThreshold, aiWording: settings.ai.aiWording }} />
        </Card>
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        <Card className="border-danger/30">
          <CardHeader label="Explicit approval" title="Live email sending" action={<Badge tone={settings.liveSending.enabled ? "red" : "neutral"}>{settings.liveSending.enabled ? "Approved" : "Off"}</Badge>} />
          <p className="mb-4 text-sm text-muted">Off by default. Even when approved, a campaign only sends real email if you launch it in live mode and type the confirmation. Demo campaigns can never use the live transport.</p>
          <LiveSendingForm enabled={settings.liveSending.enabled} locked={deps.env.demoMode || !deps.env.liveEmailEnabled} />
        </Card>
        <Card>
          <CardHeader label="Data processing" title="Gemini free tier" />
          <GeminiAckForm acknowledged={settings.ai.geminiDataAcknowledged} />
        </Card>
      </div>

      <Card>
        <CardHeader label="Setup reference" title="Inbound email, webhook & scheduler" />
        <ol className="list-decimal space-y-2 pl-5 text-sm text-muted">
          <li>In Resend, add a dedicated subdomain (e.g. <code className="text-fg">reply.yourdomain.com</code>), enable <b className="font-medium text-fg">Receiving</b> and publish the MX record Resend shows (lowest priority value). Using a subdomain leaves your existing mailboxes untouched.</li>
          <li>Verify a sending domain and set <code className="text-fg">RESEND_FROM_EMAIL</code>. Set <code className="text-fg">RESEND_INBOUND_DOMAIN</code> to the receiving subdomain.</li>
          <li>Create a webhook for <code className="text-fg">email.received</code>, <code className="text-fg">email.delivered</code>, <code className="text-fg">email.bounced</code>, <code className="text-fg">email.complained</code> pointing to <code className="break-all text-fg">{appUrl}/api/webhooks/resend</code>; put its signing secret in <code className="text-fg">RESEND_WEBHOOK_SECRET</code>.</li>
          <li>Set <code className="text-fg">CRON_SECRET</code> in Vercel and as a GitHub Actions secret; the included workflow calls <code className="break-all text-fg">{appUrl}/api/jobs/tick</code> every 5 minutes (Vercel Hobby cron alone runs only once a day).</li>
        </ol>
      </Card>
    </div>
  );
}
