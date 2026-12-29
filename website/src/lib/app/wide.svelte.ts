import { MediaQuery } from 'svelte/reactivity';

// the computer layout starts here, the same width as tailwind's `lg:`. use `lg:` for sizes and this only when the markup changes
export const wide = new MediaQuery('min-width: 1024px', false);

// for the navbar of a tab: on a computer the title, the search and the buttons share one line
export const topbar = {
	class: 'lg:flex lg:flex-wrap lg:items-center lg:min-h-17 lg:py-2! [&>:nth-child(-n+2)]:lg:h-full!',
	bgClass: 'lg:bg-ios-light-surface lg:dark:bg-ios-dark-surface',
	innerClass: 'lg:contents!',
	titleClass: 'lg:static! lg:translate-none! lg:mx-4! lg:max-w-[calc(100%-2rem)]',
	subnavbarClass: 'lg:ml-auto lg:grow lg:basis-56 lg:max-w-96',
	rightClass: 'lg:h-11! xl:order-last lg:ms-0! lg:me-4',
};

// goes up when something was saved, so what shows the balance can ask for it again
export const saved = $state({ times: 0 });
