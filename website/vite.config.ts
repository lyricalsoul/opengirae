import tailwindcss from '@tailwindcss/vite';
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	server: {
		allowedHosts: ['girae.io', 'zealously-infracostal-branda.ngrok-free.dev', 'localhost', '.loca.lt']
	},
	ssr: {
		noExternal: ['framework7-icons']
	},
	// 11 MB more, so only the build that sends them to tombo makes them. hidden: no page says where they are
	build: { sourcemap: process.env.SOURCE_MAPS === '1' && 'hidden' },
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) => filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},

			// runs as a plain Node/Bun server in Docker, see website/Dockerfile
			adapter: adapter(),

			// what each error says it came from. without it, kit uses the time of the build
			...(process.env.GIT_COMMIT_SHA && { version: { name: process.env.GIT_COMMIT_SHA } })
		})
	],
});
