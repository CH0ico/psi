/** @type {import('tailwindcss').Config} */

export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    container: {
      center: true,
    },
    extend: {
      colors: {
        surface: 'var(--color-bg-primary)',
        'surface-alt': 'var(--color-bg-secondary)',
        'surface-deep': 'var(--color-bg-tertiary)',
        'surface-hover': 'var(--color-bg-hover)',
        line: 'var(--color-border-primary)',
        'line-subtle': 'var(--color-border-secondary)',
        content: 'var(--color-text-primary)',
        'content-secondary': 'var(--color-text-secondary)',
        'content-muted': 'var(--color-text-muted)',
        accent: 'var(--color-accent)',
        'accent-hover': 'var(--color-accent-hover)',
        'accent-subtle': 'var(--color-accent-subtle)',
        success: 'var(--color-success)',
        warning: 'var(--color-warning)',
        danger: 'var(--color-danger)',
        info: 'var(--color-info)',
      },
      boxShadow: {
        brutal: 'var(--shadow-brutal, 4px 4px 0 #1a1a1a)',
        theme: 'var(--shadow-brutal)',
      },
      borderRadius: {
        theme: 'var(--border-radius, 0.75rem)',
      },
    },
  },
  plugins: [],
};
