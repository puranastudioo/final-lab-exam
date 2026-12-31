# Individual work record

Fields marked TO COMPLETE need the student. They were left open rather than invented.

## Work items and history

| ID | Outcome and acceptance | Depends on | Commit subject | State |
|---|---|---|---|---|
| N0 | Keep the starter identifiable: tag `baseline` rebuilds and shows the faults | - | Baseline: supplied Nereid starter | Done |
| N1 | A pilot gets the exact best action: agrees with full enumeration on 61 dives | N0 | Rebuild decision engine | Done |
| N2 | A scientist sees every surviving explanation: Mirror is Ambiguous | N0 | Rebuild decision engine | Done |
| N3 | A command spends energy once, on any replica | N1 | Rebuild decision engine | Done |
| N4 | Three roles can fly, review and publish in the browser | N1-N3 | Client, tests, operations | Done |
| N5 | The service survives a lost replica and a bad release | N3 | Client, tests, operations | Done |
| N6 | Story moved through a hosted board, pull request, Actions run and registry digest | N5 | - | Pull request 1 opened; Actions verify and image jobs passed on 6464c67. Board, independent review and registry digest TO COMPLETE |

Definition of done: acceptance check written, independent expected result agrees, unit, API and browser suites pass, self-review recorded, deployed by `ops/release.sh`, rehearsal verified against the expected release.

## Engineering decisions

1. **Planner state holds every node's packets.** Constraint: exact advice for 12 windows and 6 packets. Options: key by Ice holdings (starter), full holdings, Monte Carlo. Chosen: full holdings, bit-packed. Evidence: the starter's key gives LOG 91.03; the correct answer is TX 99.18. Reconsider if instances grow past about a million states.
2. **Cache immutable versions and read the version from PostgreSQL.** Constraint: the latest view must match the acknowledged version. Options: cache live state and delete on write (starter), or version keys. Chosen: version keys, at the cost of one small query per read. Reconsider if that query becomes the bottleneck.
3. **Scientific assumption: outcomes are independent given the window readings.** The paper prescribes it. The archive generator adds a shared shift per batch, so real losses within a dive may be correlated and the expected values too confident. Evidence that would change this: losses clustering by batch beyond what the readings explain.
4. **An illegal but known packet is 409; an unknown packet is 400.** The first conflicts with accepted state, the second is malformed input.
5. **Kept the supplied model weights.** The training command reproduces them exactly. The fault was in serving: range divided by 20 instead of 25.

## AI assistance

Claude (Anthropic) was used heavily: it analysed the paper, wrote most of the code, tests and documents, and ran the checks. Claims were accepted only with evidence:

| AI claim or output | Check | Decision |
|---|---|---|
| The starter's planner is wrong | Separate Python calculation and full enumeration | Replaced |
| First seeded test generator | Only 63 actions over 61 dives, so energy was nearly always too low | Rejected and rewritten; now 123 actions |
| Test expecting WAIT in a tie | Hand reasoning: LOG and TX tie, and ASCII order decides | Test corrected, code kept |
| Test expecting that removing R4 lowers Mirror's value | Energy allows only one later send, and R5 is the better one | Test corrected |
| First redesign, drawn as flat illustration | The student rejected it as cartoonish; a second try with open 3D models was also rejected | Replaced with a photoreal scene in a neutral glass layout, following references the student supplied |
| Redesigned phone layout | Browser test failed: hidden labels made the page scroll sideways | Fixed |
| First interface build | Screenshot showed a CSS clash that tests had missed | Fixed |

The scene picture and its looping video were generated with Higgsfield at the student's request. They are decoration: no reading, position or result is taken from them, and the video stops when the system asks for reduced motion.

## Self-review

Known limits: role accounts are shared, not personal. The planner runs in the API process. Legacy dives keep states written under the old energy rule, so replaying them reports a divergence. Three moderate advisories remain in the TypeORM dependency chain.

Independent usability observation: not done. I was in the exam hall and could not involve another person.

My own review, looking at the app as a user:

| What I saw | What I asked for | Result |
|---|---|---|
| First design was dark and crowded with text | Bright, minimal, easy to navigate | Light layout, large numbers, details folded away |
| Submarines looked cartoonish | A more mature look, using my references | Drawings replaced |
| 3D models still did not look mature | Realistic images | One realistic underwater scene |
| I wanted the water to move | A loop that does not feel like a loop | Slow looping video, off for reduced motion |
| Vehicle labels were confusing and "Ice" was unclear | Clearer wording | Labels say what each vehicle carries; Ice is named as the surface station |
| Lower panels were plain and white | A theme, better font and visibility | Ocean colours and a new font |

Student's signature: TO COMPLETE.
