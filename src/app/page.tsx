import type { Metadata } from 'next';
import CalculatorScreen from '@/app/calculator/page';

export const metadata: Metadata = {
  title: { absolute: 'zimCalculator' },
};

export default function Home() {
  return <CalculatorScreen />;
}