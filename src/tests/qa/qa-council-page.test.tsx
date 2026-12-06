// @vitest-environment jsdom
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import QaCouncilPage from '@/app/qa-council/page';

describe('/qa-council Page — 4-Stage UI & Non-Master Commit Protection', () => {
  it('renders all 4 stage tabs, compiles sample 3-provider feed into 2 consensus clusters, and hides master commit box by default', () => {
    render(<QaCouncilPage />);

    expect(screen.getByTestId('qa-council-page')).toBeDefined();
    expect(screen.getByTestId('council-tab-pack')).toBeDefined();
    expect(screen.getByTestId('council-tab-feedin')).toBeDefined();
    expect(screen.getByTestId('council-tab-triage')).toBeDefined();
    expect(screen.getByTestId('council-tab-meta')).toBeDefined();

    // Initially 0 consensus clusters on empty feed
    expect(screen.getByTestId('council-consensus-count').textContent).toContain('0건');

    // Click load sample fixture -> instantly compiles 2 consensus clusters client-side
    fireEvent.click(screen.getByTestId('council-load-sample-btn'));
    expect(screen.getByTestId('council-consensus-count').textContent).toContain('2건');

    // Switch to Triage tab -> non-master (`canCommitMaster = false`) must NOT see master commit box
    fireEvent.click(screen.getByTestId('council-tab-triage'));
    expect(screen.getByTestId('council-step-triage')).toBeDefined();
    expect(screen.queryByTestId('council-master-commit-box')).toBeNull();
    expect(screen.queryByTestId('council-commit-btn')).toBeNull();

    // Switch to Meta tab -> shows meta table & 2 $0 immunity stubs
    fireEvent.click(screen.getByTestId('council-tab-meta'));
    expect(screen.getByTestId('council-step-meta')).toBeDefined();
    expect(screen.getByTestId('council-meta-table')).toBeDefined();

    // Switch to Pack tab -> shows 3 provider prompt copy buttons
    fireEvent.click(screen.getByTestId('council-tab-pack'));
    expect(screen.getByTestId('council-copy-prompt-claude')).toBeDefined();
    expect(screen.getByTestId('council-copy-prompt-chatgpt')).toBeDefined();
    expect(screen.getByTestId('council-copy-prompt-gemini')).toBeDefined();
  });
});
