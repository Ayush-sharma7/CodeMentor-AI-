import React from 'react'

export function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="glass-card rounded-2xl p-6 space-y-3">
        <div className="skeleton h-5 w-48" />
        <div className="skeleton h-7 w-72" />
        <div className="skeleton h-4 w-full max-w-xl" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="glass-card rounded-2xl p-5 space-y-3">
            <div className="skeleton h-3 w-24" />
            <div className="skeleton h-7 w-20" />
            <div className="skeleton h-3 w-28" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 glass-card rounded-2xl p-5 space-y-3">
          <div className="skeleton h-4 w-48" />
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="skeleton h-12 w-full" />
          ))}
        </div>
        <div className="glass-card rounded-2xl p-5 space-y-3">
          <div className="skeleton h-4 w-36" />
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="skeleton h-6 w-full" />
          ))}
        </div>
      </div>
    </div>
  )
}

export function ListSkeleton({ rows = 4 }) {
  return (
    <div className="space-y-2.5">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="skeleton h-14 w-full" />
      ))}
    </div>
  )
}
