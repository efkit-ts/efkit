// jsdom does not implement scrolling: a navigation scrolls to the top, and no test asserts it.
window.scrollTo = () => undefined;
