import Image from 'next/image';
import Link from 'next/link';
import { LabDipCard } from '@/components/LabDipCard';
import { LabDipDemo } from '@/components/LabDipDemo';
import { CATALOG, getGarment } from '@/lib/catalog';
import type { FidelityReport } from '@/lib/fidelity';
import featured from '@/lib/featured-reading.json';

const steps = [
  {
    title: 'Get a photo that works',
    body: "A live coach watches your pose through the camera and says the one thing to fix next: step back, face the camera, let your arms hang. When everything passes it takes the photo itself. Clothsy AI places clothes most accurately on exactly this kind of photo, so this is where accuracy starts.",
  },
  {
    title: 'Pick while it renders',
    body: 'A garment starts rendering the moment you pick it, three at a time, while you keep browsing. By the time you open a look it is usually finished.',
  },
  {
    title: 'Read the result',
    body: "Every look comes with a reading: how close the colour is to the product, whether the pattern survived, and whether your face, pose and background stayed yours. It's measured on your device, against the product photo and your own photo.",
  },
];

const speed = [
  ['Your photo goes up once.', 'Every look after that refers to it by id, so no render waits for a 2 MB upload.'],
  ['Garments go up before you ask.', "The rack's product photos are sent to Clothsy while you browse, so a render never waits for one."],
  ['One request, one render.', 'Each request waits on the line until the image is ready instead of polling, and identical requests share a single render and a single credit.'],
  ['Close to the renderer.', "Candor's server is pinned to the same US East region as Clothsy's API, so each call crosses a few milliseconds, not an ocean."],
];

export default function Home() {
  const hero = CATALOG.find((g) => g.id === 'camel-trench') ?? CATALOG[0];
  return (
    <>
      <section className="mx-auto grid max-w-7xl gap-12 px-4 pb-20 pt-12 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:gap-16 lg:pt-20">
        <div className="max-w-[42rem]">
          <h1 className="wd-wide text-display font-[800] tracking-[-0.01em]">
            Try clothes on in seconds. See how much to trust each picture.
          </h1>
          <p className="mt-6 text-lede text-ink-soft">
            Candor is a fitting room for your own photo. It coaches the photo, renders looks while you browse, and checks every result
            against the product: colour, pattern, your face, your pose.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/fit" className="btn btn-primary">
              Take my photo
            </Link>
            <Link href="/fit?with=model" className="btn btn-line">
              Try a demo model
            </Link>
          </div>
          <p className="mt-6 text-sm text-ink-soft">For adults 18 and over. Built on the Clothsy AI try-on API.</p>
        </div>

        {hero?.signature && (
          <div className="relative grid gap-4 sm:grid-cols-[minmax(0,0.85fr)_minmax(0,1fr)] sm:items-end lg:block lg:min-h-[34rem]">
            <div className="card mx-auto w-3/5 overflow-hidden sm:w-auto lg:absolute lg:right-0 lg:top-0 lg:w-[58%]">
              <Image src={hero.image} alt={`Product photo: ${hero.colorName.toLowerCase()} ${hero.name.toLowerCase()}`} width={768} height={1020} priority className="h-auto w-full" />
            </div>
            <div className="lg:absolute lg:bottom-0 lg:left-0 lg:w-[62%]">
              <LabDipDemo standard={hero.signature.swatch} garmentName={`${hero.colorName} ${hero.name.toLowerCase()}`} />
            </div>
          </div>
        )}
      </section>

      <FeaturedReading />

      <section aria-labelledby="how" className="border-y border-rule bg-card/60">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
          <h2 id="how" className="wd-wide text-3xl font-bold">
            How Candor works
          </h2>
          <ol className="mt-10 grid gap-10 md:grid-cols-3">
            {steps.map((step, i) => (
              <li key={step.title} className="max-w-[34ch]">
                <span aria-hidden className="figure block text-[3.5rem] font-[300] leading-none text-ink-soft">
                  {i + 1}
                </span>
                <h3 className="mt-3 text-xl font-bold">{step.title}</h3>
                <p className="mt-2 text-ink-soft">{step.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section aria-labelledby="speed" className="mx-auto grid max-w-7xl gap-10 px-4 py-20 sm:px-6 lg:grid-cols-[1fr_1.4fr]">
        <div className="max-w-[30ch]">
          <h2 id="speed" className="wd-wide text-3xl font-bold">
            Fast because nothing waits on anything else
          </h2>
          <p className="mt-4 text-ink-soft">
            Clothsy does the rendering. Everything around it is built so that the render is the only thing you ever wait for.
          </p>
          <Link href="/engine" className="link mt-6 inline-block font-semibold">
            See the live numbers in the engine room
          </Link>
        </div>
        <dl className="grid gap-x-10 gap-y-8 sm:grid-cols-2">
          {speed.map(([title, body]) => (
            <div key={title} className="border-t-2 border-ink pt-3">
              <dt className="font-bold">{title}</dt>
              <dd className="mt-1.5 text-ink-soft">{body}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="photo" className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="card grid gap-6 p-6 sm:p-10 md:grid-cols-[1fr_1.3fr]">
          <h2 id="photo" className="wd-wide text-2xl font-bold">
            Where your photo goes
          </h2>
          <div className="space-y-3 text-ink-soft">
            <p>
              To Clothsy AI, which makes the try-on images and keeps uploaded photos for up to 35 days. Nowhere else. Candor&apos;s server
              keeps nothing, and your photo and looks stay in this browser until you delete them.
            </p>
            <p>
              Rather not use your own photo? The demo models are AI-generated people who don&apos;t exist.{' '}
              <Link href="/privacy" className="link text-ink">
                Read the privacy notes
              </Link>
            </p>
          </div>
        </div>
      </section>
    </>
  );
}

/** A real Clothsy AI render with the reading Candor's own code produced for it (see /lab). */
function FeaturedReading() {
  const garment = getGarment(featured.garment);
  if (!garment) return null;
  const report = featured.report as FidelityReport;
  return (
    <section aria-labelledby="real" className="mx-auto max-w-7xl px-4 pb-20 sm:px-6">
      <div className="max-w-[44rem]">
        <h2 id="real" className="wd-wide text-3xl font-bold">
          A real reading
        </h2>
        <p className="mt-3 text-ink-soft">
          Clothsy AI rendered this trench well, but lighter than the product. The picture alone wouldn&apos;t tell you; the reading
          does, and the swatch shows the colour you&apos;d actually get.
        </p>
      </div>
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1.25fr] lg:gap-6">
        <figure>
          <Image src={featured.person} alt="The original photo: an AI-generated model in a white t-shirt" width={1024} height={1536} className="h-auto w-full bg-well" />
          <figcaption className="mt-2 text-sm text-ink-soft">The photo. An AI-generated model, not a real person.</figcaption>
        </figure>
        <figure>
          {/* The result is shown exactly as Clothsy returned it (unoptimised), keeping its AI label. */}
          <Image src={featured.result} alt={`AI-generated preview of the model wearing the ${garment.colorName.toLowerCase()} ${garment.name.toLowerCase()}`} width={1024} height={1536} unoptimized className="h-auto w-full bg-well" />
          <figcaption className="mt-2 text-sm text-ink-soft">AI-generated try-on by Clothsy AI.</figcaption>
        </figure>
        <LabDipCard className="sm:col-span-2 lg:col-span-1" garmentName={`${garment.colorName} ${garment.name.toLowerCase()}`} standard={garment.signature?.swatch ?? null} report={report} />
      </div>
      <p className="mt-4 text-sm text-ink-soft">
        Measured on {new Date(featured.measuredAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })} with the same code every
        look gets.{' '}
        <Link className="link" href="/lab">
          Re-measure it yourself
        </Link>
      </p>
    </section>
  );
}
