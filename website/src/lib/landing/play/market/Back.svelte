<script lang="ts">
	// only on a phone, where what is open takes the whole page
	let { href, text }: { href: string; text: string } = $props();
</script>

<a {href}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 4l-8 8 8 8" /></svg>{text}</a>

<style>
	a {
		display: none;
	}
	@media (max-width: 820px) {
		a {
			display: flex;
			align-items: center;
			gap: 0.6rem;
			min-height: 3.25rem;
			padding: 0 var(--gut);
			font-weight: 800;
			font-size: 1.15rem;
			text-decoration: none;
		}
		svg {
			width: 1.4rem;
		}
	}
</style>
