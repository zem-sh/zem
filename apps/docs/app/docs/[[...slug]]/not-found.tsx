import { NotFound } from '@/components/layouts/not-found';
import { NotFoundSuggestions } from './not-found.client';

export default function NotFoundPage() {
  return (
    <NotFound>
      <NotFoundSuggestions />
    </NotFound>
  );
}
