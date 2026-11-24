/**
 * Fills a dev database with a small, realistic sample: well-known AI video tools (with their
 * real websites), a 60-day click history that matches each box's `clickCount`, and a few articles.
 *
 * `npm run db:seed:sample`            create or update the sample data
 * `npm run db:seed:sample -- --reset` remove the sample boxes, their clicks/banners and articles
 *
 * Banners go to `demo/` (on S3 or in UPLOAD_DIR), so `npm run db:seed:demo -- --reset` also removes the boxes.
 * Refuses to run when NODE_ENV is production.
 */
import { createHash } from "node:crypto";
import sharp from "sharp";
import { env } from "../app/config/env.js";
import { prisma } from "../app/core/lib/prisma.js";
import { deleteFiles, putFile } from "../app/core/lib/storage.js";
import type { BoxStatus } from "../generated/prisma/client.js";

const DEMO_DIR = "demo";
const SLUG_PREFIX = "sample-";
const DAY_MS = 24 * 60 * 60 * 1000;
const HISTORY_DAYS = 60;

interface SampleBox {
  name: string;
  url: string;
  tagline?: string;
  description?: string;
  status: BoxStatus;
  clicks: number;
  ageDays: number;
}

const BOXES: SampleBox[] = [
  {
    name: "Runway",
    url: "https://runwayml.com",
    tagline: "Cinematic video from text and images",
    description: "Generate, extend and edit video clips with Gen-series models, plus motion brush and camera controls.",
    status: "APPROVED",
    clicks: 1840,
    ageDays: 58,
  },
  {
    name: "Kling AI",
    url: "https://klingai.com",
    tagline: "Realistic motion, long clips",
    description: "Text-to-video and image-to-video with strong physics and up to two-minute generations.",
    status: "APPROVED",
    clicks: 1525,
    ageDays: 55,
  },
  {
    name: "Pika",
    url: "https://pika.art",
    tagline: "Playful effects for any clip",
    description: "Turn ideas into short videos and add effects like Pikaffects, swaps and lip-sync.",
    status: "APPROVED",
    clicks: 1310,
    ageDays: 57,
  },
  {
    name: "HeyGen",
    url: "https://www.heygen.com",
    tagline: "AI avatars and video translation",
    description:
      "Create presenter videos with lifelike avatars and translate them into 40+ languages with voice cloning.",
    status: "APPROVED",
    clicks: 1190,
    ageDays: 52,
  },
  {
    name: "Synthesia",
    url: "https://www.synthesia.io",
    tagline: "Training videos without a camera",
    description: "Studio-quality avatar videos from a script, built for corporate training and onboarding.",
    status: "APPROVED",
    clicks: 980,
    ageDays: 50,
  },
  {
    name: "Luma Dream Machine",
    url: "https://lumalabs.ai/dream-machine",
    tagline: "Fast, fluid text-to-video",
    description: "Generate high-quality shots from prompts or images, with keyframes and looping.",
    status: "APPROVED",
    clicks: 870,
    ageDays: 47,
  },
  {
    name: "Hailuo AI",
    url: "https://hailuoai.video",
    tagline: "Expressive characters from a prompt",
    status: "APPROVED",
    clicks: 715,
    ageDays: 41,
  },
  {
    name: "OpusClip",
    url: "https://www.opus.pro",
    tagline: "Long videos into viral shorts",
    description: "Finds the best moments in a long video, reframes them vertically and adds captions automatically.",
    status: "APPROVED",
    clicks: 640,
    ageDays: 44,
  },
  {
    name: "Descript",
    url: "https://www.descript.com",
    tagline: "Edit video by editing text",
    description:
      "Transcribe, cut filler words, and fix audio by editing a document. Includes Overdub and Studio Sound.",
    status: "APPROVED",
    clicks: 560,
    ageDays: 39,
  },
  {
    name: "InVideo AI",
    url: "https://invideo.io",
    tagline: "Full videos from a single prompt",
    status: "APPROVED",
    clicks: 485,
    ageDays: 36,
  },
  {
    name: "Captions",
    url: "https://www.captions.ai",
    tagline: "AI captions and eye-contact fix",
    description: "Mobile-first editor for talking-head videos: auto captions, AI dubbing and gaze correction.",
    status: "APPROVED",
    clicks: 410,
    ageDays: 33,
  },
  {
    name: "VEED",
    url: "https://www.veed.io",
    description: "Browser-based editor with subtitles, background removal and AI avatars for social video.",
    status: "APPROVED",
    clicks: 330,
    ageDays: 30,
  },
  {
    name: "D-ID",
    url: "https://www.d-id.com",
    tagline: "Make any photo talk",
    status: "APPROVED",
    clicks: 255,
    ageDays: 26,
  },
  {
    name: "Kaiber",
    url: "https://kaiber.ai",
    tagline: "Music videos on autopilot",
    description: "Audio-reactive animations and stylized visuals for musicians and artists.",
    status: "APPROVED",
    clicks: 190,
    ageDays: 21,
  },
  {
    name: "Pictory",
    url: "https://pictory.ai",
    tagline: "Blog posts into videos",
    status: "APPROVED",
    clicks: 120,
    ageDays: 15,
  },
  {
    name: "Colossyan",
    url: "https://www.colossyan.com",
    description: "Interactive training videos with avatars, quizzes and branching scenarios.",
    status: "APPROVED",
    clicks: 64,
    ageDays: 9,
  },
  {
    name: "Elai.io",
    url: "https://elai.io",
    tagline: "Presenter videos from a URL",
    status: "APPROVED",
    clicks: 0,
    ageDays: 2,
  },
  // Waiting for review in the admin panel.
  {
    name: "Fliki",
    url: "https://fliki.ai",
    tagline: "Text to video with realistic voices",
    description: "Turn scripts, blogs and tweets into narrated videos with stock footage and 2,000+ voices.",
    status: "PENDING",
    clicks: 0,
    ageDays: 1,
  },
  {
    name: "Viggle",
    url: "https://viggle.ai",
    tagline: "Make characters dance and move",
    status: "PENDING",
    clicks: 0,
    ageDays: 1,
  },
  {
    name: "Haiper",
    url: "https://haiper.ai",
    description: "Generate and repaint short video clips from text or images.",
    status: "PENDING",
    clicks: 0,
    ageDays: 0,
  },
  // A spammy submission the admin turned down.
  {
    name: "FREE AI VIDEO UNLIMITED!!!",
    url: "https://free-ai-video-unlimited.example",
    tagline: "100% free no signup click now",
    status: "REJECTED",
    clicks: 0,
    ageDays: 6,
  },
];

interface SampleArticle {
  title: string;
  excerpt: string;
  content: string;
  ageDays: number | null; // null = draft
}

const ARTICLES: SampleArticle[] = [
  {
    title: "How to Pick an AI Video Generator in 2026",
    excerpt: "Text-to-video, avatars, or clip repurposing? Start from the job you need done, not the hype.",
    ageDays: 20,
    content: `AI video tools have split into a few clear categories. Picking the right one is mostly about knowing which category your project belongs to.

## 1. Generative video (text or image to video)

Tools like **Runway**, **Kling**, **Pika** and **Luma Dream Machine** create new footage from a prompt or a still image. They are great for:

- Concept shots and mood films
- B-roll you could never film yourself
- Short social clips with a strong visual hook

Expect to generate several takes per shot. Prompt for camera movement ("slow dolly in", "handheld") as well as the subject.

## 2. Avatar and presenter video

**Synthesia**, **HeyGen**, **Colossyan** and **D-ID** put a talking presenter on screen from a script. Use them for training, onboarding, product walkthroughs and localization.

## 3. Editing and repurposing

**Descript**, **OpusClip**, **Captions** and **VEED** don't invent footage; they make editing existing footage faster: transcripts, auto-captions, highlight detection, vertical reframing.

## A quick checklist

1. What is the final format (16:9 ad, 9:16 short, training module)?
2. Do you need a human face on screen?
3. Do you own the source footage already?
4. How many languages do you publish in?

Answer those four and the shortlist usually writes itself.`,
  },
  {
    title: "Text-to-Video Prompting: 7 Habits That Actually Help",
    excerpt: "Shorter prompts, explicit camera moves, and one idea per shot. Small habits, much better clips.",
    ageDays: 12,
    content: `Most disappointing generations come from prompts that try to do too much. These habits consistently produce better results across today's models.

## One shot, one idea

Describe a single continuous shot. If your idea needs a cut, generate two clips and edit them together.

## Lead with the subject, then the action

> A red vintage bicycle leaning on a brick wall, rain starting to fall, puddles forming.

## Name the camera

"Static wide shot", "slow push-in", "drone flyover", "handheld close-up". Models respond strongly to camera language.

## Specify light and time of day

"Golden hour", "neon-lit at night", "overcast soft light" change the whole mood for free.

## Use an image as the first frame

Image-to-video gives you far more control over composition and character consistency than text alone.

## Keep it short

Long prompts often get partially ignored. Two or three sentences is plenty.

## Iterate on seeds, not essays

When a take is close, rerun with small edits instead of rewriting everything.`,
  },
  {
    title: "Turning One Podcast Episode Into Ten Shorts",
    excerpt: "A practical repurposing workflow with clip-finding, captions and vertical reframing.",
    ageDays: 5,
    content: `A one-hour video podcast holds more short-form content than most teams ever publish. Here is a workflow that takes about an hour.

## Step 1: Find the moments

Upload the full episode to a clip finder such as **OpusClip**. It scores segments by hook strength and returns a ranked list. Skim the top 20 and keep the best 10.

## Step 2: Clean the transcript

In **Descript**, remove filler words and long pauses. A tighter clip almost always performs better.

## Step 3: Reframe and caption

Reframe to 9:16 with speaker tracking, then add large, high-contrast captions. Most short-form video is watched on mute.

## Step 4: Write a hook title

The first two seconds decide everything. Put the most surprising line first, even if it was said at the end.

## Step 5: Schedule, don't dump

Publish one or two per day rather than all ten at once, and watch which topics earn the most saves.`,
  },
  {
    title: "Why APVID Ranks Tools by Verified Clicks",
    excerpt: "No paid placements: the order on our homepage comes from real visitors, counted once per day.",
    ageDays: 30,
    content: `Every directory has to decide how to order its listings. We chose the simplest signal we could defend: **how many real visitors chose to visit each tool**.

## How a click is counted

- Clicks go through our redirect, so we can count them before sending you on.
- Each visitor counts **once per tool per 24 hours**.
- Known bots and crawlers are ignored.
- We never store your IP address, only a salted one-way hash used for the 24-hour check.

## What this means for makers

You can't buy a higher spot. Share your listing, make a product people want to try, and the ranking follows.

## What this means for visitors

The top of the list reflects what other people found worth a look, which is a decent starting point when you're exploring a crowded category.`,
  },
  {
    title: "Draft: Best AI Dubbing Tools Compared",
    excerpt: "Side-by-side test of voice cloning and lip-sync quality across five tools.",
    ageDays: null,
    content: `Work in progress. Testing HeyGen, Captions, and others on the same 60-second clip in Spanish, German and Japanese.

## Criteria

- Voice similarity
- Lip-sync accuracy
- Turnaround time
- Price per minute`,
  },
];

const toSlug = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

const escapeXml = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

function hueFor(name: string) {
  return createHash("md5").update(name).digest().readUInt16BE(0) % 360;
}

function bannerSvg(name: string, subtitle: string, hue: number) {
  const from = `hsl(${hue}, 70%, 42%)`;
  const to = `hsl(${(hue + 50) % 360}, 75%, 22%)`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${from}"/>
      <stop offset="1" stop-color="${to}"/>
    </linearGradient>
  </defs>
  <rect width="100%" height="100%" fill="url(#g)"/>
  <circle cx="1100" cy="120" r="280" fill="#fff" fill-opacity="0.07"/>
  <circle cx="140" cy="680" r="220" fill="#000" fill-opacity="0.15"/>
  <rect x="560" y="200" width="160" height="160" rx="36" fill="#fff" fill-opacity="0.15"/>
  <polygon points="615,240 615,320 685,280" fill="#fff"/>
  <text x="640" y="490" text-anchor="middle" font-family="Arial, Helvetica, sans-serif"
    font-size="84" font-weight="700" fill="#fff">${escapeXml(name)}</text>
  <text x="640" y="560" text-anchor="middle" font-family="Arial, Helvetica, sans-serif"
    font-size="34" fill="#fff" fill-opacity="0.85">${escapeXml(subtitle)}</text>
</svg>`;
}

/** Deterministic PRNG (mulberry32) so reruns give the same click history. */
function createRandom(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const USER_AGENTS = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36",
];

async function seedSample() {
  const random = createRandom(20261124);
  const now = Date.now();

  for (const box of BOXES) {
    const slug = `${SLUG_PREFIX}${toSlug(box.name)}`;
    const bannerPath = `${DEMO_DIR}/${slug}.webp`;
    const subtitle = box.tagline ?? new URL(box.url).hostname.replace(/^www\./, "");
    const banner = await sharp(Buffer.from(bannerSvg(box.name, subtitle, hueFor(box.name))))
      .webp({ quality: 82 })
      .toBuffer();
    await putFile(bannerPath, banner, "image/webp");

    const createdAt = new Date(now - box.ageDays * DAY_MS - Math.floor(random() * DAY_MS));
    const data = {
      name: box.name,
      websiteUrl: box.url,
      tagline: box.tagline ?? null,
      description: box.description ?? null,
      bannerPath,
      status: box.status,
      clickCount: box.clicks,
      createdAt,
    };
    const saved = await prisma.box.upsert({ where: { slug }, create: { slug, ...data }, update: data });

    // Click rows spread between listing date and now, weighted toward recent days.
    await prisma.click.deleteMany({ where: { boxId: saved.id } });
    if (box.clicks > 0) {
      const span = Math.min(box.ageDays, HISTORY_DAYS) * DAY_MS;
      const clicks = Array.from({ length: box.clicks }, () => ({
        boxId: saved.id,
        ipHash: createHash("sha256").update(`${slug}:${random()}`).digest("hex"),
        userAgent: USER_AGENTS[Math.floor(random() * USER_AGENTS.length)]!,
        createdAt: new Date(now - Math.floor(random() ** 1.6 * span)),
      }));
      await prisma.click.createMany({ data: clicks });
    }
  }

  for (const article of ARTICLES) {
    const slug = `${SLUG_PREFIX}${toSlug(article.title)}`;
    const publishedAt = article.ageDays === null ? null : new Date(now - article.ageDays * DAY_MS);
    const data = {
      title: article.title,
      excerpt: article.excerpt,
      content: article.content,
      publishedAt,
      createdAt: publishedAt ?? new Date(now),
    };
    await prisma.article.upsert({ where: { slug }, create: { slug, ...data }, update: data });
  }

  const totalClicks = BOXES.reduce((sum, box) => sum + box.clicks, 0);
  console.log(`Sample data ready: ${BOXES.length} boxes, ${totalClicks} clicks, ${ARTICLES.length} articles.`);
}

async function resetSample() {
  const boxes = await prisma.box.deleteMany({ where: { slug: { startsWith: SLUG_PREFIX } } });
  const articles = await prisma.article.deleteMany({ where: { slug: { startsWith: SLUG_PREFIX } } });
  await deleteFiles(BOXES.map((box) => `${DEMO_DIR}/${SLUG_PREFIX}${toSlug(box.name)}.webp`));
  console.log(`Removed ${boxes.count} sample boxes and ${articles.count} sample articles.`);
}

if (env.NODE_ENV === "production") {
  console.error("Refusing to seed sample data in production.");
  process.exitCode = 1;
} else {
  try {
    await (process.argv.includes("--reset") ? resetSample() : seedSample());
  } catch (error) {
    console.error("Sample seed failed:", error);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}
