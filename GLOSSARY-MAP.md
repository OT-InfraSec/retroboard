# Glossary Map

## Contexts

- [Retro boards](./docs/SPEC.md): real-time team retrospectives (glossary is §2 of the spec)
- [OKR](./packages/okr-domain/GLOSSARY.md): shared objectives, key results, check-ins and a three-year roadmap
- [Crazy ideas of the month](./docs/SPEC.md#13-crazy-ideas-of-the-month): instance-wide proposals, selection, lifecycle, and archiving

## Relationships

- **OKR → Retro boards**: OKR reuses the retro Session's display name to record the Author of a Check-in. Crazy ideas also snapshot that display name, but OKRs share no other data with retro boards.
- **Crazy ideas → Retro boards**: Crazy ideas are instance-wide, not a Team or Board aggregate. A retro ID is optional selection provenance only, never an access or feedback-card relationship.
- The retro **Team** (a config-file entry) and the OKR **Person** are unrelated concepts.
