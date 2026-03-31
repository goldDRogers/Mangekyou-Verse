const { PrismaClient } = require('@prisma/client');
const axios = require('axios');
const { slugify } = require('../../utils/slugify');

const prisma = new PrismaClient();

/**
 * Mangekyou Verse Centralized Ingestion Service
 */
class IngestionService {
  /**
   * Normalizes Jikan (MAL) data into unified format
   */
  normalizeJikan(anime) {
    const title = anime.title_english || anime.title;
    const releaseYear = anime.year || (anime.aired?.from ? new Date(anime.aired.from).getFullYear() : null);
    
    return {
      malId: anime.mal_id,
      tmdbId: null, // Jikan doesn't provide TMDB ID by default
      title,
      slug: slugify(title),
      englishTitle: anime.title_english,
      nativeTitle: anime.title_japanese,
      synopsis: anime.synopsis,
      type: "ANIME",
      status: anime.status === "Currently Airing" ? "AIRING" : "FINISHED",
      posterUrl: anime.images?.jpg?.large_image_url,
      bannerUrl: anime.images?.jpg?.image_url,
      score: anime.score || 0,
      popularity: anime.popularity || 0,
      releaseYear,
      totalEpisodes: anime.episodes,
      genres: anime.genres?.map(g => g.name) || [],
      studios: anime.studios?.map(s => s.name) || []
    };
  }

  /**
   * Normalizes TMDB data into unified format
   */
  normalizeTMDB(item, mediaType) {
    const title = item.name || item.title;
    const releaseDate = item.first_air_date || item.release_date;
    const releaseYear = releaseDate ? new Date(releaseDate).getFullYear() : null;

    return {
      malId: null,
      tmdbId: item.id,
      title,
      slug: slugify(title),
      englishTitle: item.name || item.title,
      nativeTitle: item.original_name || item.original_title,
      synopsis: item.overview,
      type: mediaType, // 'CARTOON' or 'MOVIE'
      status: "FINISHED", // TMDB discovery often doesn't give clean airing status in short list
      posterUrl: item.poster_path ? `https://image.tmdb.org/t/p/w500${item.poster_path}` : null,
      bannerUrl: item.backdrop_path ? `https://image.tmdb.org/t/p/original${item.backdrop_path}` : null,
      score: item.vote_average || 0,
      popularity: Math.round(item.popularity || 0),
      releaseYear,
      totalEpisodes: null, // Needs separate call for seasons/episodes
      genres: [], // Needs separate call or genre map
      studios: []
    };
  }

  /**
   * Fetches full anime data from Jikan
   */
  async fetchJikanAnime(malId) {
    try {
      const JIKAN_API = process.env.JIKAN_API || 'https://api.jikan.moe/v4';
      const response = await axios.get(`${JIKAN_API}/anime/${malId}/full`);
      return response.data.data;
    } catch (error) {
      if (error.response?.status === 429) {
        console.warn(`[Ingestion] Jikan Rate Limit for ${malId}, retrying...`);
        throw error; // BullMQ will retry
      }
      throw error;
    }
  }

  /**
   * Fetches episodes from Jikan
   */
  async fetchJikanEpisodes(malId) {
    try {
      const JIKAN_API = process.env.JIKAN_API || 'https://api.jikan.moe/v4';
      const response = await axios.get(`${JIKAN_API}/anime/${malId}/episodes`);
      return response.data.data;
    } catch (error) {
      if (error.response?.status === 429) throw error;
      console.error(`[Ingestion] Jikan Episodes Error for ${malId}:`, error.message);
      return [];
    }
  }

  /**
   * Centralized Deduplication & Upsert Logic
   */
  async upsertShow(normalizedData) {
    const { slug, malId, tmdbId, title, genres, studios, ...rest } = normalizedData;

    try {
      console.log(`[Ingestion] Processing: ${title}`);

      // 1. Deduplication Layer
      let existingShow = await prisma.show.findFirst({
        where: {
          OR: [
            { slug },
            malId ? { malId } : null,
            tmdbId ? { tmdbId } : null
          ].filter(Boolean)
        }
      });

      if (existingShow) {
        console.log(`[Ingestion] Duplicate detected for: ${title} (ID: ${existingShow.id})`);
      }

      // 2. Upsert Show
      const show = await prisma.show.upsert({
        where: { slug: existingShow?.slug || slug },
        update: {
          ...rest,
          // Only update malId/tmdbId if they are currently null to merge data sources
          malId: existingShow?.malId || malId,
          tmdbId: existingShow?.tmdbId || tmdbId
        },
        create: {
          ...rest,
          slug,
          title,
          malId,
          tmdbId
        }
      });

      // 3. Handle Genres Relation
      if (genres && genres.length > 0) {
        for (const genreName of genres) {
          const genre = await prisma.genre.upsert({
            where: { name: genreName },
            update: {},
            create: { name: genreName }
          });

          await prisma.showGenre.upsert({
            where: { showId_genreId: { showId: show.id, genreId: genre.id } },
            update: {},
            create: { showId: show.id, genreId: genre.id }
          });
        }
      }

      // 4. Handle Studios Relation
      if (studios && studios.length > 0) {
        for (const studioName of studios) {
          const studio = await prisma.studio.upsert({
            where: { name: studioName },
            update: {},
            create: { name: studioName }
          });

          await prisma.showStudio.upsert({
            where: { showId_studioId: { showId: show.id, studioId: studio.id } },
            update: {},
            create: { showId: show.id, studioId: studio.id }
          });
        }
      }

      console.log(`[Ingestion] Upserted: ${title}`);
      return show;
    } catch (error) {
      console.error(`[Ingestion] Failed: ${title}`, error.message);
      throw error; // Re-throw for BullMQ retry
    }
  }

  /**
   * Fetches and links related shows (sequels, prequels, etc.)
   */
  async ingestRelations(showId, malId) {
    try {
      const JIKAN_API = process.env.JIKAN_API || 'https://api.jikan.moe/v4';
      const response = await axios.get(`${JIKAN_API}/anime/${malId}/relations`);
      const relations = response.data.data;

      if (!relations) return;

      for (const rel of relations) {
        const type = rel.relation.toUpperCase().replace(/\s+/g, '_');
        // Map Jikan relation types to our RelationType enum
        const mappedType = type === 'SPIN_OFF' ? 'SPINOFF' : (['SEQUEL', 'PREQUEL', 'SIDE_STORY'].includes(type) ? type : 'OTHER');

        for (const entry of rel.entry) {
          if (entry.type !== 'anime') continue;

          // Find related show by malId or slug
          const relatedShow = await prisma.show.findFirst({
            where: {
              OR: [
                { malId: entry.mal_id },
                { slug: slugify(entry.name) }
              ]
            }
          });

          if (relatedShow && relatedShow.id !== showId) {
            await prisma.showRelation.upsert({
              where: {
                showId_relatedShowId_type: {
                  showId,
                  relatedShowId: relatedShow.id,
                  type: mappedType
                }
              },
              update: {},
              create: {
                showId,
                relatedShowId: relatedShow.id,
                type: mappedType
              }
            });
          }
        }
      }
      console.log(`[Ingestion] Relations updated for show: ${showId}`);
    } catch (error) {
      console.error(`[Ingestion] Relations failure for show: ${showId}`, error.message);
    }
  }

  /**
   * Centralized Episode Implementation
   */
  async ingestEpisodes(showId, episodes) {
    try {
      console.log(`[Ingestion] Processing episodes for show: ${showId}`);
      
      for (const ep of episodes) {
        const number = ep.mal_id || ep.episode_number;
        if (!number) continue;

        await prisma.episode.upsert({
          where: { showId_number: { showId, number } },
          update: {
            title: ep.title || `Episode ${number}`,
            description: ep.synopsis || ep.overview,
            airedAt: ep.aired ? new Date(ep.aired) : (ep.air_date ? new Date(ep.air_date) : null),
            filler: ep.filler || false,
            thumbnail: ep.images?.jpg?.image_url || null
          },
          create: {
            showId,
            number,
            title: ep.title || `Episode ${number}`,
            description: ep.synopsis || ep.overview,
            airedAt: ep.aired ? new Date(ep.aired) : (ep.air_date ? new Date(ep.air_date) : null),
            filler: ep.filler || false,
            thumbnail: ep.images?.jpg?.image_url || null
          }
        });
      }
      
      console.log(`[Ingestion] Finished episodes for show: ${showId}`);
    } catch (error) {
      console.error(`[Ingestion] Episode failure for show: ${showId}`, error.message);
      throw error;
    }
  }
}

module.exports = new IngestionService();
