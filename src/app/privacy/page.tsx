import type { Metadata } from 'next';
import { ForgetButton } from '@/components/ForgetButton';

export const metadata: Metadata = { title: 'Privacy' };

const sections = [
  {
    title: 'Your photo',
    body: [
      "Your photo is checked on this device first; nothing is sent while the coach is looking. When you choose to send it, a cropped copy goes to Clothsy AI, the service that makes the try-on images, and nowhere else.",
      'Clothsy AI processes it on servers in the United States and keeps uploaded photos for up to 35 days. Candor sends it only after you confirm it is a photo of you and that you are 18 or older.',
      "Only use a photo of yourself. Don't upload photos of other people or of anyone under 18.",
    ],
  },
  {
    title: 'What Candor keeps',
    body: [
      "Candor's server holds no photos and no accounts. It keeps short-lived, in-memory references (the id Clothsy gives your photo, finished look links that expire within a day) so a repeat request doesn't render twice, plus an anonymous cookie that limits how many free try-ons one browser can use on this demo.",
      'Your photo, your looks and their readings are stored in this browser (IndexedDB) so they survive a reload. You can delete them all below.',
    ],
  },
  {
    title: 'The images',
    body: [
      'Try-on images are AI-generated. Each is labelled as such where it appears and when downloaded; the file is saved exactly as Clothsy produced it, including the AI-generated label in its metadata.',
      'The fidelity reading is measured on this device by comparing the result with the product photo and your own photo. It is an estimate, not a guarantee of how the garment will look or fit.',
    ],
  },
  {
    title: 'Demo models and products',
    body: ['The demo models are AI-generated people who do not exist. Every product on the rack is an AI-generated image of a fictional garment.'],
  },
];

const slug = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-');

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 pt-10 sm:px-6">
      <h1 className="wd-wide text-display font-[800]">Privacy</h1>
      <p className="mt-4 text-lede text-ink-soft">What happens to your photo, in plain words.</p>
      <div className="mt-10 grid gap-10">
        {sections.map((s) => (
          <section key={s.title} aria-labelledby={slug(s.title)}>
            <h2 id={slug(s.title)} className="text-xl font-bold">
              {s.title}
            </h2>
            <div className="mt-2 space-y-3 text-ink-soft">
              {s.body.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </div>
          </section>
        ))}
        <section aria-labelledby="delete" className="card p-6">
          <h2 id="delete" className="text-xl font-bold">
            Delete everything on this device
          </h2>
          <p className="mt-2 text-ink-soft">
            Removes your photo, looks and readings from this browser. Clothsy AI deletes uploaded photos on its own schedule, within 35
            days.
          </p>
          <ForgetButton />
        </section>
      </div>
    </div>
  );
}
