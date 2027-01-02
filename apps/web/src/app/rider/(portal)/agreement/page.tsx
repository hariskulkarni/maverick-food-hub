import { redirect } from 'next/navigation';
import { requestLocale } from '@/i18n/request-locale';
import { RIDER_AGREEMENT, RIDER_AGREEMENT_APPROVED } from '@/lib/rider-consent';
import { formatIst } from '@/lib/ist';
import { prisma } from '@/server/db';
import { getRiderPortalState } from '@/server/rider-portal';
import { AgreementSections } from '../../_components/agreement-sections';
import { PageHeaderStatic } from '../../_components/page-header-static';
import { AcceptAgreement } from './accept';

export const dynamic = 'force-dynamic';

export default async function RiderAgreementPage() {
  const s = await getRiderPortalState();
  if (s.state !== 'ok') redirect('/rider/login');
  const language = await requestLocale();
  const text = RIDER_AGREEMENT.text[language];
  const profile = await prisma.riderProfile.findUnique({
    where: { userId: s.rider.userId },
    select: { agreementVersion: true, agreementAt: true },
  });
  const accepted = profile?.agreementVersion === RIDER_AGREEMENT.version && profile.agreementAt;
  return (
    <div className="space-y-4">
      <PageHeaderStatic title={text.title} intro={text.intro} />
      <AgreementSections sections={text.sections} />
      {accepted
        ? <p className="rounded-2xl border border-success/30 bg-success/10 p-4 text-sm"><span className="font-semibold">You accepted this.</span> <span>{formatIst(accepted, { dateStyle: 'medium', timeStyle: 'short' })}</span></p>
        : RIDER_AGREEMENT_APPROVED && <AcceptAgreement version={RIDER_AGREEMENT.version} language={language} label={text.accept} />}
      <p className="text-xs text-muted-foreground">Version {RIDER_AGREEMENT.version}</p>
    </div>
  );
}
