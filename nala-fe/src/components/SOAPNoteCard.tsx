import { Edit2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { Card, CardHeader, CardTitle, CardContent } from '#/components/ui/card';

interface SOAPNoteCardProps {
  title: string;
  children: ReactNode;
  accentColor?: string;
  showEdit?: boolean;
}

export const SOAPNoteCard = ({ title, children, accentColor = 'bg-gray-200', showEdit = false }: SOAPNoteCardProps) => {
  return (
    <Card className={`rounded-2xl border-gray-100 relative overflow-visible`}>
      <div className={`absolute left-0 top-0 bottom-0 w-1 ${accentColor} rounded-l-2xl`} />
      <CardHeader className="flex flex-row items-start justify-between mb-0 pb-4">
        <CardTitle className="text-xs font-semibold uppercase tracking-widest text-gray-400">
          {title}
        </CardTitle>
        {showEdit && (
          <Edit2 strokeWidth={1.5} className="w-4 h-4 text-gray-300 cursor-pointer hover:text-nala-teal transition-colors shrink-0" />
        )}
      </CardHeader>
      <CardContent className="pt-0">
        {children}
      </CardContent>
    </Card>
  );
};
