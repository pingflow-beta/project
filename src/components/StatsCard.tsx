import React from 'react';
import { LucideIcon, TrendingUp, TrendingDown } from 'lucide-react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import Link from 'next/link';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

interface StatsCardProps {
  label: string;
  value: string;
  icon: LucideIcon;
  trend?: string;
  trendUp?: boolean;
  color?: 'blue' | 'green' | 'purple' | 'orange' | 'red';
  onClick?: () => void;
  href?: string;
}

const colorMap = {
  blue:   'bg-primary-50 text-primary-600',
  green:  'bg-success-50 text-success-600',
  purple: 'bg-purple-50 text-purple-600',
  orange: 'bg-amber-50 text-amber-600',
  red:    'bg-danger-50 text-danger-600',
};

export function StatsCard({ label, value, icon: Icon, trend, trendUp, color = 'blue', onClick, href }: StatsCardProps) {
  const inner = (
    <>
      <div className="flex justify-between items-start mb-3">
        <div className={cn("w-9 h-9 rounded-lg flex items-center justify-center", colorMap[color])}>
          <Icon className="w-4 h-4" />
        </div>
        {trend && (
          <span className={cn(
            "flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full",
            trendUp
              ? "bg-success-50 text-success-700"
              : "bg-danger-50 text-danger-700"
          )}>
            {trendUp ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
            {trend}
          </span>
        )}
      </div>
      <div className="space-y-1">
        <p className="text-sm text-gray-500 font-medium">{label}</p>
        <h3 className="text-2xl font-semibold text-gray-900 tracking-tight">{value}</h3>
      </div>
    </>
  );

  const cardClasses = cn(
    "card p-5 transition-all text-left block w-full",
    (href || onClick) && "hover:shadow-soft cursor-pointer active:scale-[0.99] duration-150"
  );

  if (href) {
    return <Link href={href} className={cardClasses}>{inner}</Link>;
  }

  if (onClick) {
    return <button onClick={onClick} className={cardClasses}>{inner}</button>;
  }

  return <div className={cardClasses}>{inner}</div>;
}
