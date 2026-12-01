import cssx from '@cssxio/unplugin/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const theme = `
@theme reference {
  --color-brand: #646cff;
  --color-background: #ffffff;
  --color-foreground: #09090b;
  --color-primary: #18181b;
  --color-primary-foreground: #fafafa;
  --color-destructive: #dc2626;
  --color-destructive-foreground: #fafafa;
  --color-secondary: #f4f4f5;
  --color-secondary-foreground: #18181b;
  --color-accent: #f4f4f5;
  --color-accent-foreground: #18181b;
  --color-input: #e4e4e7;
  --color-ring: #71717a;
  --font-display: ui-rounded, "Avenir Next", "Segoe UI", sans-serif;
  --animate-logo-spin: logo-spin 20s linear infinite;

  @keyframes logo-spin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }
}
`;

export default defineConfig({
  plugins: [cssx({ cssFileName: 'cssx.css', theme }), react()],
});
