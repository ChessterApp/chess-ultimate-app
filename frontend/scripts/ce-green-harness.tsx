/**
 * Harness pages for scripts/ce-green-scan.ts: the Chess Empire coach home and verified-student
 * home rendered with fixture props (the real pages need a CE coach / linked student account).
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import EmpireCoachHome from '@/components/empire/EmpireCoachHome';
import EmpireHomePage from '@/components/empire/EmpireHomePage';
import ru from '../messages/ru.json';

const render = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="ru" messages={ru} timeZone="UTC">
      {node}
    </NextIntlClientProvider>,
  );

/** Stand-in coach photo: a neutral grey portrait, so the scan sees only the ring around it. */
const PHOTO =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" fill="#9a9a9a"/><circle cx="48" cy="38" r="18" fill="#d4d4d4"/><rect x="18" y="62" width="60" height="40" rx="30" fill="#d4d4d4"/></svg>',
  );

const student = (id: string, first_name: string, current_razryad: string | null, current_league: string) => ({
  id,
  first_name,
  last_name: 'К.',
  status: 'active',
  branch_id: 'b',
  current_razryad,
  current_league,
});

export function renderHarness() {
  return {
    // Alex's 2026-12-11 screenshot: quick links, league breakdown, roster with placement badges.
    coachHome: render(
      <EmpireCoachHome
        coachDisplayName="Алексей"
        photoUrl={PHOTO}
        branchName="Гагарин Парк"
        stats={{
          total: 4,
          withRazryad: 2,
          leagueBreakdown: [
            { league: 'C', count: 2 },
            { league: 'B', count: 1 },
            { league: 'A', count: 1 },
          ],
        }}
        roster={[
          student('1', 'Али', '3rd', 'A'),
          student('2', 'Дана', '4th', 'B'),
          student('3', 'Ерлан', null, 'C'),
          student('4', 'Мира', 'none', 'C'),
        ]}
      />,
    ),
    studentHome: render(
      <EmpireHomePage
        state="verified"
        studentDisplayName="Али"
        profile={{
          id: 'stu',
          first_name: 'Али',
          last_name: 'М.',
          branch_id: 'b',
          status: 'active',
          date_of_birth: null,
          branch_name: 'Гагарин Парк',
          coach_name: 'Алексей',
          razryad: '3rd',
          current_rating: 856,
          current_league: 'B',
          league_tier: 'silver',
          current_level: 7,
          current_lesson: 94,
          total_lessons: 120,
        }}
        ratings={[
          { date: '2026-08-01', rating: 790 },
          { date: '2026-09-01', rating: 812 },
          { date: '2026-10-01', rating: 801 },
          { date: '2026-11-01', rating: 840 },
          { date: '2026-12-01', rating: 856 },
        ]}
        rank={{ branch_rank: 3, school_rank: 12, branch_size: 40, school_size: 85 }}
        bestSurvivalScore={14}
        bestDefeatedBot={{ name: 'Bot', rating: 900 }}
      />,
    ),
  };
}
