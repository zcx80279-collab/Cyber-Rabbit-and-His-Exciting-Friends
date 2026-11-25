import React, { useState, useEffect, useRef, useCallback } from 'react';
import { getStoredCharacters } from '../utils/characterArchiveStorage';
import {SharedArchiveControls} from './SharedArchiveControls';
import {ArchiveAiWorkshop} from './ArchiveAiWorkshop';
import { ArchiveIndexView } from './ArchiveIndexView';
import { CharacterProfileView } from './CharacterProfileView';
import { CharacterProfileView2 } from './CharacterProfileView2';
import { WorldSettingView } from './WorldSettingView';
import { CategoryListView } from './CategoryListView';
import { StoryWritingStudioView } from './StoryWritingStudioView';

import { MultiverseWorldArchiveView } from './MultiverseWorldArchiveView';

export type {LoreSubTab} from '../data/characterDefaults';

export type ArchiveViewType =
  | 'multiverse'
  | 'world_ai' | 'sub_story_ai' | 'world_documents' 
  | 'index' 
  | 'profile' 
  | 'profile_detail'
  | 'world' | 'world_editor' | 'world_detail' 
  | 'writing_studio'
  | 'dual_mode'
  | 'STORY' 
  | 'WORLD' 
  | 'CHARACTER' 
  | 'SCRAP' 
  | 'GALLERY' 
  | 'EVENTS' 
  | 'PERSONA';

export {DEFAULT_SIRIANA_PROFILE, DEFAULT_SIRIANA_QUOTES, DEFAULT_SIRIANA_SUBTABS, sanitizeSirianaProfile, sanitizeSirianaQuotes, sanitizeSirianaSubTabs} from '../data/characterDefaults';

export interface CharacterLoreArchiveViewProps {
  initialView?: ArchiveViewType;
  folderName?: string;
  characterImageUrl?: string | null;
  onUpdateCharacterImage?: (dataUrl: string) => void;
  onPlaySound?: (freq: number, duration?: number) => void;
  folders?: any[];
  onAddBookmark?: (data: {
    title: string;
    url: string;
    description?: string;
    tags?: string[];
    folderId?: string;
  }) => void;
  onAddLore?: (data: {
    title: string;
    summary: string;
    folderId?: string;
    tags?: string[];
  }) => void;
  isDocEditMode?: boolean;
  setIsDocEditMode?: (val: boolean) => void;
}

export const CharacterLoreArchiveView: React.FC<CharacterLoreArchiveViewProps> = ({
  initialView = 'index',
  folderName,
  characterImageUrl,
  onUpdateCharacterImage,
  onPlaySound,
  onAddBookmark,
  onAddLore,
  folders,
  isDocEditMode = false,
}) => {
  const [currentView, setCurrentView] = useState<ArchiveViewType>(() => {
    try {
      const savedView = localStorage.getItem('omnis_archive_initial_view') as ArchiveViewType | null;
      if (savedView) {
        return savedView;
      }
    } catch {}
    return initialView;
  });
  const previousInitialView = useRef(initialView);
  useEffect(() => {
    try {
      localStorage.removeItem('omnis_archive_initial_view');
    } catch {}
  }, []);
  useEffect(() => {
    if (previousInitialView.current === initialView) return;
    previousInitialView.current = initialView;
    setCurrentView(initialView);
  }, [initialView]);
  useEffect(() => {
    const handleNavigateEvent = (e: Event) => {
      const detail = (e as CustomEvent<ArchiveViewType>).detail;
      if (detail) {
        setCurrentView(detail);
        try {
          localStorage.removeItem('omnis_archive_initial_view');
        } catch {}
      }
    };
    window.addEventListener('omnis-archive-navigate', handleNavigateEvent);
    return () => window.removeEventListener('omnis-archive-navigate', handleNavigateEvent);
  }, []);
  const [selectedCharacterId, setSelectedCharacterId] = useState<string>(() => { const chars = getStoredCharacters(); return chars.find(c => c.id === 'siriana')?.id || chars[0]?.id || 'siriana'; });

  const [applyingSnapshot, setApplyingSnapshot] = useState(false);
  const [snapshotRevision, setSnapshotRevision] = useState(0);
  const handleSnapshotLoaded = useCallback(() => {
    const characters = getStoredCharacters();
    setSelectedCharacterId(characters[0]?.id ?? '');
    setCurrentView('index');
    setSnapshotRevision(revision => revision + 1);
  }, []);

  const isCategoryView = ['STORY', 'world_documents', 'CHARACTER', 'SCRAP', 'GALLERY', 'EVENTS', 'PERSONA'].includes(currentView);

  return (
    <div className="w-full h-full flex-1 flex flex-col min-h-0 overflow-hidden bg-[#06020c]">
      <SharedArchiveControls onApplying={setApplyingSnapshot} onLoaded={handleSnapshotLoaded}/>
      <div key={`${currentView}:${snapshotRevision}`} inert={applyingSnapshot} className="w-full flex-1 flex flex-col min-h-0 overflow-hidden animate-hologram-appear">
      {currentView === 'multiverse' && (
        <MultiverseWorldArchiveView
          onNavigateView={(view: ArchiveViewType) => setCurrentView(view)}
          onPlaySound={onPlaySound}
          onAddLore={onAddLore}
        />
      )}

      {currentView === 'index' && (
        <ArchiveIndexView
          onNavigateView={(view: ArchiveViewType) => setCurrentView(view)}
          onPlaySound={onPlaySound}
          onAddLore={onAddLore}
        />
      )}

      {(currentView === 'world_ai' || currentView === 'WORLD' || currentView === 'sub_story_ai') && <ArchiveAiWorkshop key={currentView === 'sub_story_ai' ? 'substory' : 'world'} mode={currentView === 'sub_story_ai' ? 'substory' : 'world'} onBack={()=>setCurrentView('index')} onEditWorld={()=>setCurrentView('world_editor')} onOpenDocuments={()=>setCurrentView(currentView === 'sub_story_ai' ? 'SCRAP' : 'world_documents')}/>}

      {currentView === 'profile' && (
        <CharacterProfileView2
          onSelectCharacter={(id: string) => setSelectedCharacterId(id)}
          onNavigateToProfile={() => setCurrentView('profile_detail')}
          onBackToIndex={() => setCurrentView('index')}
          onPlaySound={onPlaySound}
        />
      )}

      {currentView === 'profile_detail' && (
        <CharacterProfileView
          characterId={selectedCharacterId}
          folderName={folderName}
          characterImageUrl={characterImageUrl}
          onUpdateCharacterImage={onUpdateCharacterImage}
          onPlaySound={onPlaySound}
          onAddBookmark={onAddBookmark}
          onAddLore={onAddLore}
          folders={folders}
          onBackToCatalog={() => setCurrentView('profile')}
          onBackToIndex={() => setCurrentView('index')}
          onSelectCharacter={(id: string) => setSelectedCharacterId(id)}
        />
      )}

      {(currentView === 'world_editor' || currentView === 'world' || currentView === 'world_detail') && (
        <WorldSettingView
          onBackToIndex={() => currentView === 'world_detail' ? setCurrentView('multiverse') : setCurrentView('index')}
          onOpenAiTools={()=>setCurrentView('world_ai')}
          onPlaySound={onPlaySound}
          onAddLore={onAddLore}
        />
      )}

      {currentView === 'writing_studio' && (
        <StoryWritingStudioView
          onBack={() => setCurrentView('index')}
          onPlaySound={onPlaySound}
        />
      )}

      {currentView === 'dual_mode' && (
        <div className="flex w-full h-full gap-3 p-3 bg-[#020504] overflow-hidden">
          <div className="flex-1 border border-[#00ff9d]/20 rounded-xl overflow-hidden bg-[#050d0a]/80 shadow-[0_0_20px_rgba(0,255,157,0.05)]">
             <CharacterProfileView
              characterId={selectedCharacterId}
              folderName={folderName}
              characterImageUrl={characterImageUrl}
              onUpdateCharacterImage={onUpdateCharacterImage}
              onPlaySound={onPlaySound}
              onAddBookmark={onAddBookmark}
              onAddLore={onAddLore}
              folders={folders}
              onBackToIndex={() => setCurrentView('index')}
            />
          </div>
          <div className="flex-1 border border-[#00ff9d]/20 rounded-xl overflow-hidden bg-[#040c09]/80 shadow-[0_0_20px_rgba(0,255,157,0.05)]">
             <WorldSettingView
               onBackToIndex={() => setCurrentView('index')}
               onOpenAiTools={()=>setCurrentView('world_ai')}
               onPlaySound={onPlaySound}
               onAddLore={onAddLore}
             />
          </div>
        </div>
      )}

      {isCategoryView && (
        <CategoryListView 
          category={(currentView === 'world_documents' ? 'WORLD' : currentView) as any}
          onBack={() => setCurrentView('index')}
          onNavigateView={(view: ArchiveViewType) => setCurrentView(view)}
          onPlaySound={onPlaySound}
          isDocEditMode={isDocEditMode}
        />
      )}
      </div>
    </div>
  );
};
