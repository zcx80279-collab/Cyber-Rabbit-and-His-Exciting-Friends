import React from 'react';
import {LazyArchiveView} from './LazyArchiveView';

interface FolderEmptySlateViewProps {
  folderName: string;
  characterImageUrl?: string | null;
  onUpdateCharacterImage?: (dataUrl: string) => void;
  onPlaySound?: (freq: number, duration?: number) => void;
}

export const FolderEmptySlateView: React.FC<FolderEmptySlateViewProps> = ({
  folderName,
  characterImageUrl,
  onUpdateCharacterImage,
  onPlaySound,
}) => {
  return (
    <LazyArchiveView
      folderName={folderName}
      characterImageUrl={characterImageUrl}
      onUpdateCharacterImage={onUpdateCharacterImage}
      onPlaySound={onPlaySound}
    />
  );
};
