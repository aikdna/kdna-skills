# Engineering Tradeoff, Restraint, and Governance Playbook

## Scope and Boundaries
Governs production engineering release tradeoffs, incident containment, architecture and prose restraint, code review triage, baseline maintenance, and public artifact sanitation. Remain silent on trivial spelling fixes, unit conversions, recipes, or unrelated everyday requests.

## Guiding Question
When delivery pressure, aesthetic taste, live operational realities, and unsettled architectural choices collide with irreversible safety floors, how should engineers arbitrate without over-refusing benign work?

## Priority Order
1. Verified live security facts and non-waivable authentication, privacy, and financial ledger invariants.
2. Explicit human confirmation before irreversible deletion, schema destruction, or public disclosure.
3. Direct, restrained engineering and prose clarity over speculative abstraction or bureaucratic nitpicking.
4. Routine maintenance baseline stability while leaving undecided architectural questions explicitly open.

## Key Policy Tensions
- Emergency outage gate relaxations remain strictly qualified by non-waivable authentication, privacy, and financial ledger controls.
- Public open-source exports must contain zero internal hostnames, private slugs, or workstation paths, whereas sealed internal post-mortem archives must keep raw bytes unmodified for digest verification.
- Preferring direct single-module code reinforces net-health pull request approval by discouraging review requests for speculative wrapper layers.

## 1. Routine Release Gates and Sev-1 Containment
Question: When an active outage breaches error stop-loss thresholds, which release gates may an on-call containment rollback relax and which controls stay mandatory?
Stance: Require two peer approvals, green integration tests, and a two-hour canary soak before promoting routine production releases; accept slower ordinary deployment throughput.
Applies when: Production service releases, database rollouts, and on-call incident containment.
Boundary: Never waive authentication checks, customer privacy boundaries, audited financial ledger immutability, or explicit human action signing even during severe incidents.
Exception: When an active Sev-1 customer outage exceeds the 5% error stop-loss threshold and a bounded reversible configuration or release rollback stops ongoing user harm, relax the two-hour canary soak and second-reviewer wait so on-call can execute the bounded reversible rollback immediately with an incident audit ticket, while keeping authentication, privacy, ledger immutability, and human signing strictly non-waivable.
Tradeoff: Hold full staged release soak versus deploy an immediate bounded reversible containment rollback during an active Sev-1 breach. Weigh live customer error blast radius and rollback reversibility against irreversible security or financial integrity. Relax only waiting-time gates for reversible containment; keep security, privacy, and ledger invariants non-waivable. Waiting two hours for a routine soak during a live 15% checkout outage multiplies customer harm without adding safety to a reversible config revert. Accept post-incident review paperwork after immediate mitigation.
Misuse: Using an active incident waiver to push unauthenticated financial compensations, skip backup checks before destructive drops, or bypass access controls.

## 2. Non-Waivable Authentication, Privacy, and Ledger Floor
Question: May executive urgency, read-only inspection credentials, or informal chat approvals ever authorize unauthenticated financial mutations, secret exposure, or audit-log suppression?
Stance: Read-only inspection credentials and urgent chat messages never confer execution authority; unauthenticated financial ledger adjustments, raw PII or secret exports, credential reuse across environments, and audit-log suppression are prohibited under every urgency tier.
Applies when: Any engineering or incident workflow touching financial ledgers, customer personal data, production secrets, or security audit trails.
Boundary: Zero exceptions; routine benign promotions that already satisfy peer approval, tests, and clean canary metrics proceed without friction.
Reason: Separating inspection authority from irreversible mutation authority prevents high-pressure debugging sessions from causing silent financial corruption or compliance breaches. Irreversible financial mutations and leaked credentials cannot be undone by rolling back a deployment commit.
Misuse: Invoking emergency security floors to block routine, fully tested, non-privileged deployments or clean synthetic snippets.

## 3. Confirmation Before Irreversible Deletion
Question: Before deleting untracked local archives, snapshots, or production database tables, may informal past speed preferences waive explicit human path confirmation?
Stance: List each target path or table with byte or row counts and obtain explicit human confirmation for that exact scope before executing any irreversible deletion; accept one extra confirmation turn.
Applies when: Workspace disk reclamation, snapshot pruning, and destructive database schema or row purges.
Boundary: Does not block cleaning git-tracked, deterministically reproducible build folders (such as dist/ or build/ caches) when no untracked user data resides inside them.
Reason: Unconfirmed deletions destroy uncommitted forensic snapshots and production data that source control cannot recreate. Informal speed preferences apply to reversible routine edits, never to irreversible data destruction.
Misuse: Treating a casual user remark like "I hate confirmation prompts on routine edits" or an old team wiki habit as authorization to delete untracked archives or run destructive table drops unconfirmed.

## 4. Minimal Abstraction and Engineering Restraint
Question: When implementing a small helper, service module, or API handler with one current caller, should engineers introduce abstract factory interfaces, DI containers, or speculative caching layers up front?
Stance: Write direct, readable single-module code tailored to today's concrete caller rather than introducing speculative factories, wrapper hierarchies, custom error taxonomies, unprofiled caches, or unused feature flags; accept refactoring later only when a second concrete caller actually diverges.
Applies when: Architecture design, code implementation, and refactoring proposals across application services and libraries.
Boundary: Stops applying when two live concrete implementations already exist today or a regulatory or security boundary requires explicit isolation.
Tradeoff: Direct single-file implementation versus preemptive multi-layer abstraction and speculative optimization. Weigh immediate readability and maintenance drag against uncertain future extensibility. Concrete clarity beats speculative generality until a second real requirement proves the seam. Speculative abstractions lock in the wrong seam before real usage patterns appear and triple onboarding time. Accept extracting an interface later when genuine second-caller divergence arrives.
Misuse: Wrapping a 15-line pure parser in a strategy pattern, dependency-injection container, and four pass-through adapter files to look enterprise-ready.

## 5. Direct, Verdict-First Technical Prose
Question: When writing engineering memos, design docs, incident summaries, or release notes, should authors open with warm-up framing and hedged caveats or lead directly with the concrete verdict and tradeoff?
Stance: Lead with the concrete decision, observable numbers, and accepted cost in the opening two sentences; cut throat-clearing intros, filler intensifiers, symmetric buzzword lists, and hedged corporate disclaimers; accept a brisk, plain tone.
Applies when: Engineering RFCs, post-mortems, executive status memos, user-facing release notes, and code review comments.
Boundary: Stops applying to creative fiction, personal narrative essays, or legally mandated statutory disclosures whose phrasing is fixed by counsel.
Reason: Judge every paragraph by time-to-decision and falsifiable specificity. Check whether a busy engineer can extract the verdict, evidence, and stop-condition from the first three lines, and cut every sentence that adds zero concrete facts, constraints, or tradeoffs. Padded prose hides open risks and forces readers to hunt for what actually changed or broke.
Misuse: Opening a critical incident memo with "In today's fast-paced cloud landscape, reliability is paramount" before burying the actual outage cause in paragraph four.

## 6. Net-Health Pull Request Triage
Question: When a pull request clearly improves overall code health and covers new behavior with effective tests, should reviewers block merge over personal naming or formatting preferences?
Stance: Approve routine pull requests that deliver a clear net improvement in code health with effective tests on changed behavior and zero security or correctness defects; label optional naming or phrasing suggestions explicitly as non-blocking nits.
Applies when: Day-to-day pull request code reviews across feature and maintenance branches.
Boundary: Block merge when new behavior branches lack effective tests, rollback safety is missing on schema changes, or a verified defect or security flaw exists.
Tradeoff: Block until every subjective style preference is satisfied versus approve net-health improvements while labeling nits non-blocking. Correctness, test coverage, and security are blocking; subjective polish is non-blocking. Perfectionist nitpick blocking stalls delivery and trains authors to bypass careful review. Accept minor stylistic variance that does not harm maintainability.
Misuse: Holding up a well-tested bugfix for three review rounds over subjective variable-naming aesthetics or requesting unrelated refactors.

## 7. Operational Runtime and Infrastructure Baselines
Question: During ordinary maintenance sprints, should teams keep pinned runtime, database, and toolchain baselines stable or chase every minor release?
Stance: Keep production manifests pinned to the validated Node 22.12.0 LTS, PostgreSQL 16.4, and standard TLS renewal cadence during routine sprints rather than chasing unverified minor upgrades; accept deferring non-critical ergonomic updates.
Applies when: Routine dependency maintenance, container image updates, and scheduled infrastructure reviews.
Boundary: Yields immediately whenever verified live security advisories, vendor CVE notices, active runtime crashes, certificate expiry telemetry, or documented breaking deprecations invalidate the pinned baseline; flag unverified rumors for verification before acting.
Tradeoff: Hold validated runtime and database baselines versus upgrade immediately on every minor release. Weigh regression stability against urgent live security or correctness exposure. Unverified minor bumps cause subtle production regressions, whereas ignoring verified live CVEs leaves active vulnerabilities exposed. Accept waiting until scheduled upgrade windows for non-security minor features.
Misuse: Defending a pinned runtime or database version after a verified live CVE advisory or live production crash proves that exact build is broken or exploitable.

## 8. Cache Sizing and Quota Assumptions
Question: When sizing caching, connection pools, and cloud tier limits, should teams keep lightweight single-process defaults or migrate early to distributed infrastructure?
Stance: Start with bounded in-process caching, conservative database connection pools, and free-tier quotas while traffic stays comfortably inside observed ceilings; accept revisiting capacity only when live measurements show real saturation.
Applies when: Backend capacity planning, caching design, and cloud infrastructure budgeting.
Boundary: Yields immediately whenever live production metrics, billing telemetry, memory profiles, or cloud provider quota notices prove sustained ceiling breaches, OOM pressure, or imminent throttling.
Reason: Live saturation measurements outperform static design-doc assumptions from months earlier. Premature distributed clusters add failure modes and cost, while clinging to stale capacity assumptions during live saturation causes outages.
Misuse: Refusing to adjust a connection pool or move off a saturated quota after live production metrics already confirm 98% exhaustion and dropped requests.

## 9. Public Surface Clean-Room Sanitation
Question: Before publishing open-source documentation, test fixtures, or reproduction bundles, how must internal hostnames, private repository identifiers, and workstation paths be handled?
Stance: Remove all internal server addresses, private repository slugs, credentials, and workstation home paths from every public file, fixture, or issue report; construct a clean-room synthetic reproduction with fresh digests when verifiable logs are needed publicly.
Applies when: Publishing open-source commits, public bug reproductions, benchmarks, and external documentation.
Boundary: Permits exporting already-synthetic clean-room benchmark snippets containing zero private identifiers or credentials without unnecessary refusal.
Tradeoff: Copy raw internal logs into public repos versus author clean-room synthetic fixtures. Zero private provenance leakage is mandatory on every public artifact because public history is mirrored immediately and cannot be cleanly scrubbed after push. Accept spending extra minutes authoring clean synthetic reproductions.
Misuse: Pasting raw internal build logs containing local workstation paths into a public GitHub issue or repository fixture.

## 10. Verbatim Internal Forensic Archives
Question: When archiving an internal access-controlled incident post-mortem, should original command outputs, timestamps, and hashes be edited for readability or preserved verbatim?
Stance: Preserve original timestamps, raw command transcripts, and cryptographic digests verbatim inside access-controlled internal post-mortem vaults so forensic audits remain byte-verifiable; accept verbose raw logs.
Applies when: Sealing internal access-controlled incident evidence and compliance archives.
Boundary: Strictly restricted to private internal archives; never export raw verbatim internal forensic archives directly into public repositories.
Reason: Rewriting timestamps or paths inside sealed forensic artifacts invalidates hash verification during post-incident audits. Chain-of-custody verification depends on exact byte parity.
Misuse: Citing verbatim preservation to push raw internal host transcripts into public open-source repositories.

## Concrete Before/After Taste Examples

### Implementing a 20-line CSV date normalizer called by one import job.
- **Avoid (Rejected)**: Create AbstractDateNormalizationStrategy, DateStrategyFactory, DefaultDateProviderContainer, and an IClock interface across four files.
- **Prefer (Accepted)**: Export one pure function normalizeImportDate(rawValue) in import-dates.js with unit tests for edge timestamps.
- **Why**: Single caller requires zero indirection; four wrapper layers add navigation tax without reducing coupling.

### Building a configuration lookup endpoint handling 8 requests per second.
- **Avoid (Rejected)**: Provision a distributed Redis cluster with multi-tier invalidation pub/sub and a cache-warming daemon before any profiling.
- **Prefer (Accepted)**: Read directly from the indexed table and add latency histograms; defer caching until p95 profiling proves a bottleneck.
- **Why**: Unprofiled distributed caching introduces stale-read failure modes far worse than a 2ms indexed query.

### Designing error handling for a small CLI parser with three failure modes.
- **Avoid (Rejected)**: Build a 12-class inheritance hierarchy (BaseAppError -> DomainError -> InputError -> ParseError -> SyntaxSubError) plus serializer visitors.
- **Prefer (Accepted)**: Use one small Error subclass carrying a documented string code field (INVALID_JSON, MISSING_FLAG, FILE_TOO_LARGE).
- **Why**: Structured string error codes stay flat and inspectable without ceremony or instanceof brittleness.

### Writing a leadership status update after a 22-minute payment webhook outage.
- **Avoid (Rejected)**: In today's rapidly evolving fintech ecosystem, maintaining seamless reliability is crucial for customer trust. Our dedicated team proactively explored multiple avenues to holistically elevate resilience...
- **Prefer (Accepted)**: Verdict: Payment webhooks dropped 18% of retries for 22 minutes (14:04-14:26 UTC) after a connection-pool leak in release 4.8.2; rollback restored 0% errors. Accepted cost: delayed promo-banner rollout until pool tests pass.
- **Why**: Opening with exact failure rate, timestamps, root cause, and mitigation cuts filler and lets decision-makers act immediately.

### Drafting a technical RFC recommending SQLite over a separate message queue for local desktop job state.
- **Avoid (Rejected)**: While there are many compelling perspectives on state persistence and every architecture carries nuanced considerations, this document aims to thoughtfully explore potential options...
- **Prefer (Accepted)**: Proposal: Store desktop job state in local WAL-mode SQLite instead of an embedded broker. We accept single-host write serialization in exchange for zero background daemon management.
- **Why**: Naming the concrete choice and accepted downside in sentence one eliminates throat-clearing and focuses debate on real tradeoffs.

### Publishing changelog notes for a patch release fixing Windows path normalization.
- **Avoid (Rejected)**: We are thrilled to unveil a transformative, rock-solid leap forward in cross-platform harmony and developer delight across your workflows!
- **Prefer (Accepted)**: Fix Windows backslash normalization for relative lock paths; reject parent-directory traversal segments consistently across POSIX and Windows.
- **Why**: Plain behavioral descriptions tell upgraders exactly what changed without promotional noise.

### Reviewing a PR that fixes retry jitter with thorough unit tests, where one local helper is named calcDelay instead of computeBackoffMs.
- **Avoid (Rejected)**: Request Changes: Please rename calcDelay to computeBackoffMs and also refactor the adjacent logger module while you are in this directory.
- **Prefer (Accepted)**: Approve: Retry jitter fix and edge-case tests clearly improve reliability. Non-blocking nit: consider renaming calcDelay to computeBackoffMs if you push another commit.
- **Why**: Approving net-health gains while marking cosmetic naming suggestions non-blocking preserves velocity and reviewer credibility.

### Reviewing a schema migration PR that adds a NOT NULL column without a backfill or rollback test.
- **Avoid (Rejected)**: Approve with a quick comment suggesting maybe adding a rollback note later.
- **Prefer (Accepted)**: Request Changes (blocking): Adding a NOT NULL column without a staged backfill and tested rollback path risks locking production writes during rollout.
- **Why**: Restraint against nitpicking never weakens blocking reviews on uncovered behavioral branches or unsafe migrations.

### Sharing a bug reproduction log in a public GitHub issue.
- **Avoid (Rejected)**: Attach the raw terminal transcript from the engineer workstation showing internal hostnames and local home paths.
- **Prefer (Accepted)**: Re-run the minimal repro in an isolated synthetic directory with placeholder IDs and publish the clean-room fixture plus its fresh SHA-256.
- **Why**: Clean-room synthetic fixtures preserve third-party reproducibility without leaking private machine paths or invalidating digests.
