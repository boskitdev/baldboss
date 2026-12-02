# AI-Assisted Development Disclosure

BaldBoss was created for the Napster API Ignite Hackathon with extensive AI-assisted development.

## Development

The project owner defined the product direction, evaluation workflow, user experience, configuration model, and operational constraints. AI assistance was used throughout the development process, including architectural planning, code generation and revision, database design, integration work, debugging, automated tests, documentation, and deployment support. The project owner directed feature decisions and conducted live product testing.

## AI in the Product

At runtime, BaldBoss uses the Napster API and Companion SDK for conversational avatars, real-time voice interaction, agent behavior, native research where enabled, and tool calling.

BaldBoss provides the application layer around those conversations: configurable personas and weighted rubrics, session orchestration, context persistence, authenticated tools, proposal revisions, assessment validation, scoring, and reporting. AI agents generate criterion-level assessment inputs; the application validates them and calculates weighted scores deterministically rather than accepting an arbitrary overall score.

## Demonstration and Limitations

The hosted application uses real Napster-powered meetings. Live development sessions have demonstrated voice conversations, automatic meeting titles, persisted conversation observations, initial and final assessments, contribution acceptance, research source reporting, and completed evaluation reports.

These demonstrations do not guarantee successful completion or complete evidence in every meeting. Speech recognition and native research depend on provider behavior, reported sources are not independently verified by default, and incomplete evaluations are represented as such.

Synthetic fixtures used for isolated automated tests are separate from genuine live meetings and are not presented as real provider output.

See the [README](README.md) and [system architecture](ARCHITECTURE.md) for more information about the application and its integration boundaries.
