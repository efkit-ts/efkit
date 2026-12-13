/** The email stylesheet: Tailwind's theme with pixel sizes, then the components' defaults. */
export const emailSheet = `
@layer theme, base, components, utilities;
@import "tailwindcss/theme" layer(theme) inline;
@import "tailwindcss/utilities" layer(utilities);
@theme inline {
  --spacing: 4px;
  --breakpoint-sm: 640px;
  --breakpoint-md: 768px;
  --breakpoint-lg: 1024px;
  --breakpoint-xl: 1280px;
  --breakpoint-2xl: 1536px;
  --container-3xs: 256px;
  --container-2xs: 288px;
  --container-xs: 320px;
  --container-sm: 384px;
  --container-md: 448px;
  --container-lg: 512px;
  --container-xl: 576px;
  --container-2xl: 672px;
  --container-3xl: 768px;
  --container-4xl: 896px;
  --container-5xl: 1024px;
  --container-6xl: 1152px;
  --container-7xl: 1280px;
  --text-xs: 12px;
  --text-xs--line-height: 16px;
  --text-sm: 14px;
  --text-sm--line-height: 20px;
  --text-base: 16px;
  --text-base--line-height: 24px;
  --text-lg: 18px;
  --text-lg--line-height: 28px;
  --text-xl: 20px;
  --text-xl--line-height: 28px;
  --text-2xl: 24px;
  --text-2xl--line-height: 32px;
  --text-3xl: 30px;
  --text-3xl--line-height: 36px;
  --text-4xl: 36px;
  --text-4xl--line-height: 36px;
  --text-5xl: 48px;
  --text-5xl--line-height: 1;
  --text-6xl: 60px;
  --text-6xl--line-height: 1;
  --text-7xl: 72px;
  --text-7xl--line-height: 1;
  --text-8xl: 96px;
  --text-8xl--line-height: 1;
  --text-9xl: 144px;
  --text-9xl--line-height: 1;
  --radius: 4px;
  --radius-xs: 2px;
  --radius-sm: 4px;
  --radius-md: 6px;
  --radius-lg: 8px;
  --radius-xl: 12px;
  --radius-2xl: 16px;
  --radius-3xl: 24px;
  --radius-4xl: 32px;
}
@layer components {
  .efkit-body {
    @apply m-0 p-0;
  }
  .efkit-button {
    @apply inline-block max-w-full leading-none no-underline;
  }
  .efkit-heading {
    @apply m-0 font-bold;
  }
  .efkit-heading-1 {
    @apply text-2xl;
  }
  .efkit-heading-2 {
    @apply text-xl;
  }
  .efkit-heading-3 {
    @apply text-lg;
  }
  .efkit-heading-4 {
    @apply text-base;
  }
  .efkit-heading-5 {
    @apply text-sm;
  }
  .efkit-heading-6 {
    @apply text-xs;
  }
  .efkit-hr {
    @apply my-5 w-full border-t border-gray-200;
  }
  .efkit-img {
    @apply block max-w-full border-0;
    outline: none;
  }
  .efkit-link {
    @apply text-blue-500 no-underline;
  }
  .efkit-preview {
    @apply hidden max-h-0 max-w-0 overflow-hidden leading-none opacity-0;
  }
  .efkit-text {
    @apply my-4 text-sm/5;
  }
}
`;
