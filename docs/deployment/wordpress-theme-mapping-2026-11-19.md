# Static legacy recommendation mapping findings

November19,2026, Asia/Tehran. Source theme received in ignored `profile_sapiba/`; user confirms no separate custom plugin owns this behavior. Only static source inspection was performed. No upstream PHP, WordPress bootstrap, SQL, SMS/payment handler or source-site mutation was executed.

## Actual implementation locations

- `functions.php`:213-249 registers the screening post type and ACF theme options page. It is not the main matching implementation.
- `patient_profile.php`:34-150 builds the displayed article selection from configured ACF option lists and legacy per-user assignments.
- `self-care.php`:41-143 contains similar option-list selection logic; the final self-care display also uses hospital-supplied content.
- `screening.php`:20-100 evaluates screening eligibility; `screening-pdf.php` duplicates comparable logic for PDF output.
- `footer.php`:179-194 labels physical_activity as **low physical activity**, confirming the field name is misleading. The positive fact maps to low_activity, without inversion.

Private source fingerprints are in `.local/wordpress-import/theme-inspection-2026-11-19.json`; the later `.local/wordpress-import/theme-mapping-verified-2026-11-19.json` binds all eight inspected source files, including the displayed patient-profile and PDF selectors, plus the collector/manifest hashes. Theme files remain private and outside Docker context; operational credentials embedded in unrelated source handlers are neither copied into product configuration nor reproduced here.

## Observed behavior and compatibility limits

| Legacy behavior | Evidence and import consequence |
| --- | --- |
| Article lists are independent additions | Each selected option repeater contributes article IDs; source merges them with a per-user hyphen-separated assignment list. User assignment/identity tables were not exported and are not required for blog import. No legacy patient records/bookmarks are inferred or transferred. |
| Condition/lifestyle article checks use PHP truthiness | Values1 and2 both pass these `if ($value)` checks, while string0 does not. This can show suggestions for an unknown patient fact. Preserve the legacy observation, but retain the new engine's approved unknown-safe behavior; do not copy this defect into active rules. |
| Sex/pregnancy article branches | Source sex0 selects men,1 selects women; pregnancy explicitly compares to1. Existing pregnancy source/rule payload `1: ...` is interpreted numerically by the screening code, not a new patient gender option. Unsupported pregnancy/diet/sexual-activity facts remain unresolved for the current target model. |
| Screening predicates combine with AND | A failed check exits the predicate loop. Rule selector value2 is a wildcard, distinct from an unknown patient fact. Numeric minima/maxima that are actually checked are inclusive. |
| Some defined fields are not enforced | The constructed screening array includes min_age/max_age/min_weight/max_height, but omits max_weight/min_height and smoking even though variables/field definitions exist. Do not activate all exported fields automatically as if the legacy code enforced them. Preserve them as source data and identify the policy delta. |
| Legacy values are cast to integers | Fractional measurements, noncanonical choices, absent values and date-based age calculation can differ from the target's exact units/calendar/unknown protocol. Source behavior is evidence, not permission to weaken target guards or invent freshness periods. |
| Empty screening result handling needs an explicit guard | The theme passes its result array into a second WP_Query. WordPress documents that empty post__in does not constrain the query to no results; a new adapter must return a deliberate empty result instead of reproducing that fallback. [Official WP_Query documentation](https://developer.wordpress.org/reference/classes/wp_query/#post-page-parameters). |

These findings establish code semantics and defects, not clinical approval. Do not fix the old website as part of import, execute its credential-bearing functions, seed reviewer grants or activate personal matching. A versioned mapping profile must preserve originals, distinguish intended mappings from legacy quirks, and retain existing target freshness/ownership/unknown guards. Actual clinical decisions and activation remain deferred section5 work.

## Next

The theme-input request is satisfied; no further custom-plugin archive is currently needed. Both collector ZIPs have since completed [104-file exact-path/hash and visual intake](wordpress-image-bundles-received-2026-11-19.md); actual scanning/application admission remains open. Continue the source-only converter and paired text-bound work, prepare the exact durable source-ID/run/checkpoint/actor/publication/rollback package and retain the separate migration/apply authorization boundary. No new application route, dependency, schema, UI or live data write is delivered by this static inspection.
