import {BUILD_ID} from './buildInfo';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ImageGalleryProvider } from './context/ImageGalleryContext.tsx';
import { WindowManagerProvider } from './context/WindowManagerContext.tsx';
import { GenreProvider } from './context/GenreContext.tsx';
import { initAutoMemoryManager } from './utils/storageCleaner.ts';
import './index.css';
import './mobile/runtime';

document.documentElement.dataset.build = BUILD_ID;
initAutoMemoryManager();

createRoot(document.getElementById('root')!).render(
  <WindowManagerProvider>
    <ImageGalleryProvider>
      <GenreProvider>
        <App />
      </GenreProvider>
    </ImageGalleryProvider>
  </WindowManagerProvider>
);
