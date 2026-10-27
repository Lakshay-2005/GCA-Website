import type { ReactNode } from "react";

export interface TableColumn<T> {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
}

interface TableProps<T> {
  columns: TableColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
}

/** Wide tables collapse into stacked cards on mobile (docs/12 §22). */
export function Table<T>({ columns, rows, rowKey }: TableProps<T>) {
  return (
    <>
      <div className="hidden overflow-x-auto rounded-card border border-neutral-200 sm:block">
        <table className="w-full text-left text-body">
          <thead className="bg-neutral-50 text-secondary text-neutral-600">
            <tr>
              {columns.map((col) => (
                <th key={col.key} className="px-4 py-3 font-semibold">
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-200">
            {rows.map((row) => (
              <tr key={rowKey(row)} className="hover:bg-neutral-50">
                {columns.map((col) => (
                  <td key={col.key} className="px-4 py-3">
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-col gap-3 sm:hidden">
        {rows.map((row) => (
          <div key={rowKey(row)} className="rounded-card border border-neutral-200 bg-surface p-4">
            {columns.map((col) => (
              <div key={col.key} className="flex justify-between gap-2 py-1 text-secondary">
                <span className="text-neutral-500">{col.header}</span>
                <span className="text-right text-neutral-900">{col.render(row)}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}
