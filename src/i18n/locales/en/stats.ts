import type { Messages } from '../../index';

export const stats: Messages['stats'] = {
  title: 'Statistics',
  toolbarTitle: 'Repository statistics: authors, activity, files',
  back: 'Back to the graph',
  refresh: 'Refresh',
  periods: {
    month: '30 days',
    quarter: '90 days',
    year: '1 year',
    all: 'All',
  },
  scope: {
    head: 'Current branch',
    all: 'All branches',
  },
  kpi: {
    commits: 'Commits',
    authors: 'Authors',
    activeDays: 'Active days',
    lines: 'Changed lines',
    merges: { one: 'including {count} merge', other: 'including {count} merges' },
    since: 'since {date}',
    perDay: '{value} commits per active day',
  },
  calendar: {
    title: 'Activity',
    day: '{date}: {commits}',
    none: 'no commits',
    less: 'Less',
    more: 'More',
  },
  timeline: {
    day: 'Commits per day',
    week: 'Commits per week',
    month: 'Commits per month',
    dayTip: '{date}: {commits}',
    weekTip: 'Week of {date}: {commits}',
    monthTip: '{date}: {commits}',
  },
  authors: {
    title: 'Authors',
    author: 'Author',
    commits: 'Commits',
    lines: 'Lines',
    period: 'Activity',
    showAll: { one: 'Show {count} more author', other: 'Show {count} more authors' },
    showLess: 'Show less',
  },
  punch: {
    title: 'Working hours',
    subtitle: 'Day and hour of commits, in their author’s time zone',
    cell: '{day}, {hour}:00: {commits}',
  },
  files: {
    title: 'Most changed files',
    commits: { one: '{count} commit', other: '{count} commits' },
  },
  types: {
    title: 'Lines by file type',
  },
  empty: 'No commits in this period.',
  truncated: 'Lines counted over the {count} most recent commits (merges excluded).',
  computed: 'Computed in {ms} ms',
  failed: 'Statistics unavailable',
};
