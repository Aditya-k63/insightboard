import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ChartPanel } from '@/components/charts/chart-panel';

describe('ChartPanel', () => {
  it('renders the title and the description', () => {
    render(
      <ChartPanel title="Requests over time" description="Events per bucket">
        <div data-testid="chart" />
      </ChartPanel>,
    );

    expect(screen.getByText('Requests over time')).toBeInTheDocument();
    expect(screen.getByText('Events per bucket')).toBeInTheDocument();
    expect(screen.getByTestId('chart')).toBeInTheDocument();
    expect(screen.getByTestId('chart-body')).toBeInTheDocument();
  });

  it('renders the empty state instead of the chart when there is no data', () => {
    render(
      <ChartPanel title="Error rate" isEmpty emptyMessage="No events yet">
        <div data-testid="chart" />
      </ChartPanel>,
    );

    expect(screen.getByTestId('chart-empty')).toHaveTextContent('No events yet');
    expect(screen.queryByTestId('chart')).not.toBeInTheDocument();
    expect(screen.queryByTestId('chart-body')).not.toBeInTheDocument();
  });

  it('renders the default empty message', () => {
    render(
      <ChartPanel title="Top events" isEmpty>
        <div data-testid="chart" />
      </ChartPanel>,
    );

    expect(screen.getByTestId('chart-empty')).toHaveTextContent(
      'No data in the selected range yet.',
    );
  });

  it('renders an optional action slot', () => {
    render(
      <ChartPanel title="Unique visitors" action={<button type="button">Refresh</button>}>
        <div data-testid="chart" />
      </ChartPanel>,
    );

    expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument();
  });
});
