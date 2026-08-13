import {
  Archive,
  File,
  FileImage,
  FileText,
  Film,
  Heart,
  Library,
  Presentation,
  SquareTerminal,
  Trash2,
  Type,
} from 'lucide-react';
import { useAppStore, type Category } from '../store/useAppStore';

const primaryCategories: Array<{ id: Category; label: string; icon: typeof Archive }> = [
  { id: 'all', label: '全部', icon: Archive },
  { id: 'text', label: '文字', icon: Type },
  { id: 'image', label: '图片', icon: FileImage },
  { id: 'word', label: 'Word', icon: FileText },
  { id: 'pdf', label: 'PDF', icon: File },
  { id: 'ppt', label: 'PPT', icon: Presentation },
  { id: 'video', label: '视频', icon: Film },
];

const libraryCategories: Array<{ id: Category; label: string; icon: typeof Archive }> = [
  { id: 'favorite', label: '收藏', icon: Heart },
  { id: 'literature', label: '文献库', icon: Library },
  { id: 'commands', label: '指令库', icon: SquareTerminal },
  { id: 'trash', label: '回收站', icon: Trash2 },
];

export function CategoryBar() {
  const category = useAppStore((state) => state.category);
  const setCategory = useAppStore((state) => state.setCategory);

  return (
    <nav className="no-drag grid grid-cols-4 gap-1.5 px-4 pb-3" aria-label="剪贴板分类">
      {primaryCategories.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          onClick={() => setCategory(id)}
          className={`category-pill ${category === id ? 'category-pill-active' : ''}`}
          aria-pressed={category === id}
        >
          <Icon size={13} strokeWidth={1.9} />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}

export function BottomLibraryNav() {
  const category = useAppStore((state) => state.category);
  const setCategory = useAppStore((state) => state.setCategory);

  return (
    <nav className="bottom-library-nav no-drag" aria-label="收藏、文献库、指令库和回收站">
      {libraryCategories.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          onClick={() => setCategory(id)}
          className={`bottom-library-item ${category === id ? 'active' : ''}`}
          aria-pressed={category === id}
        >
          <Icon size={15} strokeWidth={1.8} />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}
