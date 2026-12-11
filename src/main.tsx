import {BUILD_ID} from './buildInfo';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ImageGalleryProvider } from './context/ImageGalleryContext.tsx';
import { WindowManagerProvider } from './context/WindowManagerContext.tsx';
import { GenreProvider } from './context/GenreContext.tsx';
import { initAutoMemoryManager } from './utils/storageCleaner.ts';
import { verifyMobileFirebaseAuthOnStartup } from './utils/googleAuthPlatform.ts';
import { installDesktopFeedReporter } from './utils/desktopFeedReporter.ts';
import './index.css';
import './styles/neonRabbitCursor.css';

document.documentElement.dataset.build = BUILD_ID;
initAutoMemoryManager();
verifyMobileFirebaseAuthOnStartup();
installDesktopFeedReporter();

createRoot(document.getElementById('root')!).render(
  <WindowManagerProvider>
    <ImageGalleryProvider>
      <GenreProvider>
        <App />
      </GenreProvider>
    </ImageGalleryProvider>
  </WindowManagerProvider>
);
