import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const rootDir = import.meta.dirname;
          const distDir = path.resolve(rootDir, 'dist');
          const srcAssets = path.resolve(rootDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            includeDependenciesRecursively: false,
            groups: [
              {
                name: 'react-vendor',
                test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
                priority: 30,
              },
              {
                name: 'game-bank-franchises',
                test: /src[\\/]game[\\/]data[\\/](franchiseQuestions|expandedFranchiseBank|trapUpgradesFranchises)/,
                priority: 25,
              },
              {
                name: 'game-bank-categories',
                test: /src[\\/]game[\\/]data[\\/](categoryQuestions|expandedCategoryTraps|trapUpgradesCategories|infiniteDeepQuestions)/,
                priority: 25,
              },
              {
                name: 'game-engine',
                test: /src[\\/](game[\\/](questionBank|infiniteEngine|data[\\/]helpers)|services[\\/]api)\.ts$/,
                priority: 20,
              },
              {
                name: 'shared-ui',
                test: /src[\\/](components[\\/](TopicIntroCover|SurvivalRouletteStage|CountdownDisplay)\.tsx|pixel[\\/]TopicPixelIcons\.tsx|game[\\/](scoring|matcher|survivalEngine)\.ts|hooks[\\/](useShakeAnimation|useTwoStepConfirm|useFloorCountdown|useIsDesktopLg)\.ts|services[\\/]networkHealth\.ts)$/,
                priority: 18,
              },
              {
                name: 'setup-screens',
                test: /src[\\/]components[\\/](ModeSelector|TopicSelector|TopicRouletteScreen|VersusSetupScreen|SurvivalSetupScreen)\.tsx$/,
                priority: 15,
              },
              {
                name: 'results-screens',
                test: /src[\\/]components[\\/](ResultsScreen|VersusResultsScreen|SurvivalResultsScreen)\.tsx$/,
                priority: 15,
              },
              {
                name: 'modals',
                test: /src[\\/]components[\\/]Modals\.tsx$/,
                priority: 15,
              },
              {
                name: 'avatar-store',
                test: /src[\\/]components[\\/]AvatarStoreScreen\.tsx$/,
                priority: 15,
              },
            ],
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      ws: process.env.DISABLE_HMR === 'true' ? (false as const) : undefined,
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
