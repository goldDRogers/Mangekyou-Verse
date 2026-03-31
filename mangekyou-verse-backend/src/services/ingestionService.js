const { PrismaClient } = require('@prisma/client');
const axios = require('axios');
const { slugify } = require('../utils/slugify');
const { episodeQueue, animeQueue } = require('../queue/queue');

const prisma = new PrismaClient();
const JIKAN_API = process.env.JIKAN_API || 'https://api.jikan.moe/v4';

/**
 * Deduplication helper to find existing show by title or year
 */
async function findExistingShow(title, releaseYear) {
  // Try slug first
  const slug = slugify(title);
  let show = await prisma.show.findUnique({ where: { slug } });
  
  if (!show && releaseYear) {
    // Try title + year match
    show = await prisma.show.findFirst({
      where: {
        title: { contains: title, mode: 'insensitive' },
        releaseYear: releaseYear
      }
    });
  }
  return show;
}

/**
 * Fetches and links characters for a show
 */
async function ingestCharacters(showId, mal_id) {
  try {
    const response = await axios.get(`${JIKAN_API}/anime/${mal_id}/characters`);
    const characters = response.data.data;

    if (!characters) return;

    for (const charData of characters.slice(0, 15)) { // Limit to top 15 characters
      const { character, role } = charData;
      
      const charRecord = await prisma.character.upsert({
        where: { id: `char-${character.mal_id}` }, // Using mal_id prefix for unique mapping
        update: {
          name: character.name,
          image: character.images?.jpg?.image_url,
          role: role
        },
        create: {
          id: `char-${character.mal_id}`,
          name: character.name,
          image: character.images?.jpg?.image_url,
          role: role
        }
      });

      await prisma.showCharacter.upsert({
        where: {
          showId_characterId: {
            showId,
            characterId: charRecord.id
          }
        },
        update: { role },
        create: {
          showId,
          characterId: charRecord.id,
          role
        }
      });
    }
  } catch (err) {
    console.error(`[Ingestion] Failed characters for ${mal_id}:`, err.message);
  }
}

/**
 * Service to ingest a single anime by its Jikan ID (mal_id)
 */
async function ingestAnimeData(mal_id) {
  try {
    const response = await axios.get(`${JIKAN_API}/anime/${mal_id}/full`);
    const anime = response.data.data;

    if (!anime) throw new Error(`Anime ${mal_id} not found.`);

    const title = anime.title_english || anime.title;
    const releaseYear = anime.year || (anime.aired?.from ? new Date(anime.aired.from).getFullYear() : null);

    // 1. Deduplication check
    const existingShow = await findExistingShow(title, releaseYear);
    
    // 2. Normalize and Prep Data
    const slug = existingShow?.slug || slugify(title) || `anime-${mal_id}`;
    const data = {
      title,
      slug,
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
      totalEpisodes: anime.episodes
    };

    // 3. Upsert Show
    const result = await prisma.show.upsert({
      where: { slug },
      update: data,
      create: data
    });

    // 4. Handle Studios
    if (anime.studios) {
      for (const studio of anime.studios) {
        const studioRecord = await prisma.studio.upsert({
          where: { name: studio.name },
          update: {},
          create: { name: studio.name }
        });

        await prisma.showStudio.upsert({
          where: { showId_studioId: { showId: result.id, studioId: studioRecord.id } },
          update: {},
          create: { showId: result.id, studioId: studioRecord.id }
        });
      }
    }

    // 5. Link Characters (Directly or via Queue)
    await ingestCharacters(result.id, mal_id);

    // 6. Enqueue Episodes
    await episodeQueue.add(`episodes-${mal_id}`, { showId: result.id, mal_id }, { jobId: `eps-${mal_id}` });

    console.log(`[Ingestion] Successfully processed: ${title}`);
    return result;
  } catch (error) {
    if (error.response?.status === 429) throw error; // Retry via BullMQ
    console.error(`[Ingestion] Error ${mal_id}:`, error.message);
  }
}

/**
 * Fetches and ingests episodes for a specific anime
 */
async function ingestAnimeEpisodes(showId, mal_id) {
  try {
    const response = await axios.get(`${JIKAN_API}/anime/${mal_id}/episodes`);
    const episodes = response.data.data;

    if (!episodes) return;

    for (const ep of episodes) {
      const number = ep.mal_id;
      await prisma.episode.upsert({
        where: { showId_number: { showId, number } },
        update: {
          title: ep.title || `Episode ${number}`,
          description: ep.synopsis,
          airedAt: ep.aired ? new Date(ep.aired) : null,
          filler: ep.filler || false
        },
        create: {
          showId,
          number,
          title: ep.title || `Episode ${number}`,
          description: ep.synopsis,
          airedAt: ep.aired ? new Date(ep.aired) : null,
          filler: ep.filler || false
        }
      });
    }
  } catch (err) {
    if (err.response?.status === 429) throw err;
    console.error(`[Episodes] Failed for ${mal_id}:`, err.message);
  }
}

/**
 * Fetches and links related anime
 */
async function ingestRelations(showId, mal_id) {
  try {
    const response = await axios.get(`${JIKAN_API}/anime/${mal_id}/relations`);
    const relations = response.data.data;
    if (!relations) return;

    for (const rel of relations) {
      const type = rel.relation.toUpperCase().replace(/\s+/g, '_');
      if (!['SEQUEL', 'PREQUEL', 'SPIN_OFF', 'SIDE_STORY'].includes(type)) continue;

      for (const entry of rel.entry) {
        if (entry.type !== 'anime') continue;
        
        // Find or Enqueue related show
        const relatedMalId = entry.mal_id;
        const relatedShow = await prisma.show.findFirst({
          where: { slug: { contains: slugify(entry.name) } }
        });

        if (relatedShow) {
          await prisma.showRelation.upsert({
            where: {
              showId_relatedShowId_type: {
                showId,
                relatedShowId: relatedShow.id,
                type: type === 'SPIN_OFF' ? 'SPINOFF' : type
              }
            },
            update: {},
            create: {
              showId,
              relatedShowId: relatedShow.id,
              type: type === 'SPIN_OFF' ? 'SPINOFF' : type
            }
          });
        }
      }
    }
  } catch (err) {
    console.error(`[Relations] Failed for ${mal_id}:`, err.message);
  }
}

module.exports = { ingestAnimeData, ingestCharacters, ingestAnimeEpisodes, ingestRelations };
