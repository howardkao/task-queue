import { useEffect, useState } from 'react';
import { readPlannerStorage, writePlannerStorage } from '../../plannerStorage';
import type { PlannerScope } from '../../types';
import { SideDrawer } from '../shared/SideDrawer';
import { CalendarFeedSettings } from './CalendarFeedSettings';

export function useCalendarHours(scope: PlannerScope) {
  const [wakeUpHour, setWakeUpHour] = useState(() => {
    const saved = readPlannerStorage(scope, 'wakeUpHour');
    return saved ? parseInt(saved, 10) : 5;
  });
  const [bedTimeHour, setBedTimeHour] = useState(() => {
    const saved = readPlannerStorage(scope, 'bedTimeHour');
    return saved ? parseInt(saved, 10) : 23;
  });
  useEffect(() => {
    writePlannerStorage(scope, 'wakeUpHour', wakeUpHour.toString());
  }, [scope, wakeUpHour]);
  useEffect(() => {
    writePlannerStorage(scope, 'bedTimeHour', bedTimeHour.toString());
  }, [scope, bedTimeHour]);
  return { wakeUpHour, bedTimeHour, setWakeUpHour, setBedTimeHour };
}

interface CalendarSettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  hours: ReturnType<typeof useCalendarHours>;
  showFeeds: boolean;
}

export function CalendarSettingsDrawer({ open, onClose, hours, showFeeds }: CalendarSettingsDrawerProps) {
  return (
    <SideDrawer open={open} onClose={onClose} title="Calendar Settings">
      <div style={{ display: 'grid', gap: '20px', padding: '16px' }}>
        <div>
          <label htmlFor="calendar-wake-hour" style={settingLabelStyle}>Wake Up (Hour 0-23)</label>
          <input
            id="calendar-wake-hour"
            type="number"
            min="0"
            max="23"
            value={hours.wakeUpHour}
            onChange={e => hours.setWakeUpHour(parseInt(e.target.value, 10) || 0)}
            style={settingInputStyle}
          />
        </div>
        <div>
          <label htmlFor="calendar-bed-hour" style={settingLabelStyle}>Go to Bed (Hour 0-23)</label>
          <input
            id="calendar-bed-hour"
            type="number"
            min="0"
            max="23"
            value={hours.bedTimeHour}
            onChange={e => hours.setBedTimeHour(parseInt(e.target.value, 10) || 0)}
            style={settingInputStyle}
          />
        </div>
        <div style={{ fontSize: '13px', color: '#6b7280', lineHeight: 1.5 }}>
          Adjusting these will change the visible range of your daily calendar.
        </div>
        {showFeeds && (
          <div style={{ borderTop: '1px solid #E7E3DF', paddingTop: '16px' }}>
            <CalendarFeedSettings />
          </div>
        )}
      </div>
    </SideDrawer>
  );
}

const settingLabelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: '14px',
  fontWeight: 500,
  color: '#1D212B',
  marginBottom: '6px',
};

const settingInputStyle: React.CSSProperties = {
  width: '100%',
  padding: '10px 12px',
  border: '1px solid #E7E3DF',
  borderRadius: '10px',
  fontSize: '14px',
  fontFamily: 'inherit',
  boxSizing: 'border-box',
};
