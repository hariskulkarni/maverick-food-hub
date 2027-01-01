import { brand } from '@/lib/brand';
import { Button } from '@/components/ui/button';

export const metadata = {
  title: 'Careers',
  description: `How to ask about working at ${brand.name}.`
};

export default function CareersPage() {
  return (
    <div className="container py-12 md:py-16 max-w-3xl">
      <div className="text-xs font-semibold uppercase tracking-wider text-primary">Careers</div>
      <h1 className="display mt-2 text-3xl md:text-4xl font-semibold">Work with {brand.name}</h1>
      <p className="mt-3 text-lg text-muted-foreground">
        We have no open roles listed here at the moment. You can still write to us.
      </p>

      <section className="mt-10">
        <h2 className="display text-2xl font-semibold">How to apply</h2>
        <p className="mt-3 text-[15px] leading-relaxed text-foreground/90">
          {brand.careersEmail ? (
            <>
              Email{' '}
              <a href={`mailto:${brand.careersEmail}`} className="text-primary underline">
                {brand.careersEmail}
              </a>{' '}
              with the kind of work you are looking for, a short note about yourself, and your CV or a link to your work.
            </>
          ) : 'Tell us the kind of work you are looking for, a little about yourself, and a link to your CV or your work.'}
        </p>
        <Button asChild className="mt-6">
          <a href={brand.careersEmail ? `mailto:${brand.careersEmail}?subject=Application` : '/contact?topic=careers#message'}>Write to us</a>
        </Button>
      </section>
    </div>
  );
}
