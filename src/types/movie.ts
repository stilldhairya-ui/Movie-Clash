export interface Movie {
  id: string;
  title: string;
  overview: string;
  poster_path: string | null;
  backdrop_path: string | null;
  release_date: string;
  vote_average: number;
  vote_count: number;
  genre_ids: number[];
  popularity: number;
}

export interface MovieDetail extends Movie {
  runtime: number;
  genres: Genre[];
  tagline: string;
  budget: number;
  revenue: number;
  status: string;
  homepage: string | null;
}

export interface Genre {
  id: number;
  name: string;
}

export interface ClashMatch {
  id: string;
  movie_a: Movie;
  movie_b: Movie;
  votes_a: number;
  votes_b: number;
  created_at: string;
}
