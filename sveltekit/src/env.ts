import { defineEnvVars } from '@sveltejs/kit/env';

// Environment variables available via `$app/env/private` (server only).
// See https://svelte.dev/docs/kit/environment-variables
const optional = (value: string | undefined) => value;

export const variables = defineEnvVars({
	DATABASE_URL: {
		description: 'PostgreSQL connection string (also used by prisma.config.ts)'
	},
	JWT_SECRET: {
		description: 'Secret used to sign login JWTs'
	},
	// optional, because existing password hashes were created with whatever value
	// (possibly unset) the server had – do not change these on a running system
	SERVER_PW_SALT: {
		schema: optional,
		description: 'Salt for password hashing (cryptVersion 1)'
	},
	SERVER_PW_PEPPER: {
		schema: optional,
		description: 'Pepper for password hashing (cryptVersion 2)'
	},
	OPENAI_API_KEY: {
		schema: optional,
		description: 'OpenAI API key'
	},
	OPENAI_MODEL: {
		schema: optional,
		description: 'Model for generated segment texts (default gpt-5-mini)'
	},
	OPENAI_AGENT_MODEL: {
		schema: optional,
		description: 'Model for OER analysis and the track building agent (default gpt-5-mini)'
	},
	DOCLING_API_KEY: {
		schema: optional,
		description: 'Fallback key for the TU Graz Docling proxy, if the user has no "docling" API key'
	}
});
