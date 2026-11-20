import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DayPlan, DayRetro } from '@task-queue/shared';
import { getDailyPlanningRecord, saveDayPlan, saveDayRetro } from '../api/dailyPlanning';
import { useAuth } from './useAuth';

export function useDailyPlanningRecord(date: string) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['planningDay', user?.uid, date],
    queryFn: () => getDailyPlanningRecord(date),
    enabled: !!user,
  });
}

export function useSaveDayPlan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ date, plan, expectedVersion }: { date: string; plan: DayPlan; expectedVersion: number }) => saveDayPlan(date, plan, expectedVersion),
    onSuccess: (record) => queryClient.setQueryData(['planningDay', record.ownerUid, record.date], record),
  });
}

export function useSaveDayRetro() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ date, retro, expectedVersion }: { date: string; retro: DayRetro; expectedVersion: number }) => saveDayRetro(date, retro, expectedVersion),
    onSuccess: (record) => queryClient.setQueryData(['planningDay', record.ownerUid, record.date], record),
  });
}
