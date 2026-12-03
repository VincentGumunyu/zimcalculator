import type { Metadata } from 'next';
import { CalculatorScreen } from '@/components/calculator/CalculatorScreen';

export const metadata: Metadata = {
  title: 'Calculator',
};

// The calculator is the public entry point. It is a client component so that
// key presses, keyboard input and local history work without a server round
// trip, and so that it keeps working offline.
export default function CalculatorPage() {
  return <CalculatorScreen />;
}
