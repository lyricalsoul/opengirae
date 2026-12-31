<script lang="ts">
	// a player's picture, or the first letter of their name. its size comes from --face
	let { name, face }: { name: string; face?: string | null } = $props();
	let broken = $state<string>();
</script>

<span aria-hidden="true">{#if face && face !== broken}<img src={face} alt="" onerror={() => (broken = face)} />{:else}{[...name.trim()][0]?.toUpperCase()}{/if}</span>

<style>
	span {
		display: grid;
		place-items: center;
		flex: none;
		width: var(--face, 2.8rem);
		height: var(--face, 2.8rem);
		overflow: hidden;
		border: 3px solid var(--fg);
		border-radius: 50%;
		background: var(--yellow);
		color: var(--ink);
		font-weight: 900;
		font-size: calc(var(--face, 2.8rem) * 0.45);
		line-height: 1;
	}
	img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
</style>
