import type { SignalLevel } from '../types/status';

export interface SignalTheme {
  text: string;
  strongText: string;
  bgSoft: string;
  border: string;
  dot: string;
  label: string;
}

export const SIGNAL_STYLES: Record<SignalLevel, SignalTheme> = {
  normal: {
    text: 'text-[#047857]',
    strongText: 'text-[#047857]',
    bgSoft: 'bg-[#ECFDF5]',
    border: 'border-[#A7F3D0]',
    dot: 'bg-[#059669]',
    label: '정상',
  },
  caution: {
    text: 'text-[#B45309]',
    strongText: 'text-[#B45309]',
    bgSoft: 'bg-[#FFFBEB]',
    border: 'border-[#FDE68A]',
    dot: 'bg-[#D97706]',
    label: '지연·주의',
  },
  danger: {
    text: 'text-[#B91C1C]',
    strongText: 'text-[#B91C1C]',
    bgSoft: 'bg-[#FEF2F2]',
    border: 'border-[#FECACA]',
    dot: 'bg-[#DC2626]',
    label: '결항·통제',
  },
  unknown: {
    text: 'text-[#475569]',
    strongText: 'text-[#475569]',
    bgSoft: 'bg-[#F1F5F9]',
    border: 'border-[#CBD5E1]',
    dot: 'bg-[#64748B]',
    label: '확인필요',
  },
};
