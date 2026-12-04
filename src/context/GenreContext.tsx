import React, { createContext, useContext, useState } from 'react';

export type Genre = 'SF' | 'FANTASY' | 'ROMANCE_FANTASY';

interface GenreContextType {
  genre: Genre;
  setGenre: (genre: Genre) => void;
}

const GenreContext = createContext<GenreContextType | undefined>(undefined);

export const GenreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [genre, setGenre] = useState<Genre>('SF');
  return (
    <GenreContext.Provider value={{ genre, setGenre }}>
      {children}
    </GenreContext.Provider>
  );
};

export const useGenre = () => {
  const context = useContext(GenreContext);
  if (!context) {
    throw new Error('useGenre must be used within a GenreProvider');
  }
  return context;
};
