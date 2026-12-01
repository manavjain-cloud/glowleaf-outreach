# NINE_CHECKS — build readiness (pre-build assessment)

**Sources:** the case PDF, the supplied input template, and the evidence panel of `Glowleaf_AI_Component_Map.jpg`.
The separate "Nine Checks" document named in the build prompt was **not in the folder**; the evidence below comes from those three sources.
In the app, this page is **More → Nine Checks** (`src/content/nine-checks.ts`).

This is a pre-build assessment. It is **not** a runtime AI decision.

## Kill switches

### 01 · Problem real? — YES

- Locking a campaign takes about **nine days**, and launch windows are lost.
- About **one deal in four** closes above the approved rate.

### 02 · Workflow repeated? — YES

- About **4 campaigns a month × 12–15 micro-creators**, which is about **48–60 invitations a month**.
- The same loop repeats for every creator: invite, read the reply, negotiate.

### 03 · Input available? — YES

- **Creators** sheet: `creator_id, name, email, niche, standard_fee, max_fee`.
- **Invitations** sheet: `invite_id, creator_id, campaign, deliverables, post_deadline, manager_email`.
- Creators are reachable **by email only**.
- The supplied template holds **one sample creator (C001) and one sample invitation (INV-001)**. Real campaigns hold 12–15, so larger test scenarios are synthetic.

## Sizing

### 04 · Output valuable? — YES

- Every invitation ends as CONFIRMED, DECLINED, NO_RESPONSE or ESCALATED, and a confirmed invitation carries its fee.
- One escalation email per invitation that needs a decision.
- One consolidated summary.

### 05 · Impact measurable? — YES

- **Baseline:** about 9 days.
- **Target A:** deals close within a day.
- **Target B:** summary within two hours of upload.
- **Target C:** zero deals above the maximum.
- A and B are measured separately on every campaign page and never combined.

### 06 · ROI worth it? — YES, directional

- Fewer manager hours spent chasing and negotiating.
- Fee overruns controlled.
- Lower risk to launch windows.
- **No monetary ROI or hours-saved figure is claimed**, because the case provides none. Real processing time is measured after go-live.

## Boundary

### 07 · Failure risk OK? — YES, with controls

**Controls:**
- Preflight validation blocks all sends.
- The maximum fee is enforced in code and in the database.
- Escalation for terms outside the agent's authority.
- Global opt-out suppression, re-checked before every send.
- Demo mode by default, with an explicit live approval.

**Residual risks and their mitigations:**

| Risk | Mitigations |
|---|---|
| AI misclassification | Schema validation, confidence threshold, fee-in-text guard, no commitment without an explicit yes |
| Deliverability | Bounce escalation, visible failures, retries |
| Workflow failure | Durable jobs, retries with backoff, overdue warning, manual trigger |

### 08 · Judgment protected? — YES

- Exclusivity and paid-ad usage go to the manager.
- The AI cannot exceed the approved fee or approve uncovered terms.
- Manager decisions require exact written terms.

### 09 · Owner clear? — YES

- The Brand Manager owns the process and the exceptions.
- Each escalation goes to that invitation's `manager_email`.
- One summary is sent per manager once everything is accounted for.
