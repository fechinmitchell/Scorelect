// src/components/TeamTrends.js
// Team Trends is now the Trends tab on GAA Analysis. This keeps old links and bookmarks working.
import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';

export default function TeamTrends() {
  const { state } = useLocation();
  return <Navigate replace to="/analysis/gaa-dashboard" state={{ ...(state || {}), view: 'trends' }} />;
}
