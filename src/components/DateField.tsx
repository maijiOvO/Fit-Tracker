/** 「记在哪一天」的日期格：本地 YYYY-MM-DD，选不到将来（手打的更晚的日子由写库前的 notAfterToday 夹） */
import React from 'react';
import { localYmd } from '../utils/dateUtils';

export const DateField: React.FC<{ isCn: boolean; value: string; onChange: (ymd: string) => void; testId: string }> = ({ isCn, value, onChange, testId }) => (
  <label className="block">
    <span className="ui-section-label block mb-1">{isCn ? '日期' : 'Date'}</span>
    <input type="date" className="ui-input font-mono" value={value} max={localYmd(new Date())} onChange={e => onChange(e.target.value)} data-testid={testId} />
  </label>
);
