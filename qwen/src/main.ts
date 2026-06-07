import React, { useState, useEffect } from 'react';

interface Props {
  /** 主数据列表 */
  data?: any[];
  /** 加载状态回调 */
  onLoad?: () => Promise<void>;
}

/**
 * Main component - scaffold for the coding task
 * TODO: Implement the required functionality based on CLAUDE.md
 */
export function MainComponent({ data = [], onLoad }: Props) {
  const [items, setItems] = useState<any[]>(data);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (onLoad) {
      setLoading(true);
      onLoad()
        .then(() => setLoading(false))
        .catch((err) => {
          setError(err.message);
          setLoading(false);
        });
    }
  }, [onLoad]);

  if (loading) return <div>Loading...</div>;
  if (error) return <div>Error: {error}</div>;
  if (items.length === 0) return <div>No data</div>;

  return (
    <div>
      {items.map((item, i) => (
        <div key={i}>{JSON.stringify(item)}</div>
      ))}
    </div>
  );
}

export default MainComponent;
