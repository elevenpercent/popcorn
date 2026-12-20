export const GENRES: Record<number, string> = {
  28: 'Action',
  12: 'Adventure',
  16: 'Animation',
  35: 'Comedy',
  80: 'Crime',
  99: 'Documentary',
  18: 'Drama',
  10751: 'Family',
  14: 'Fantasy',
  36: 'History',
  27: 'Horror',
  10402: 'Music',
  9648: 'Mystery',
  10749: 'Romance',
  878: 'Sci-Fi',
  10770: 'TV Movie',
  53: 'Thriller',
  10752: 'War',
  37: 'Western',
};

/** Quick picks shown as chips; everything else lives under "More ▾". */
export const QUICK_GENRES = [27, 35, 878, 53];
export const MORE_GENRES = [28, 12, 16, 80, 18, 10751, 14, 36, 10402, 9648, 10749, 10752, 37, 99];

export const genreName = (id: number) => GENRES[id] ?? 'Other';
