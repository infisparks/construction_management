'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  FolderKanban, 
  Folder,
  FolderOpen,
  ArrowLeft,
  ChevronRight,
  HardHat,
  Camera,
  Search, 
  Upload, 
  Filter, 
  Grid, 
  List, 
  FileText, 
  Image as ImageIcon, 
  FileSpreadsheet, 
  FileCode, 
  Download, 
  Eye, 
  Trash2, 
  Star, 
  MoreVertical, 
  Building2, 
  Calendar, 
  User, 
  Tag, 
  CheckCircle2, 
  Clock, 
  HardDrive,
  Layers,
  Sparkles,
  RefreshCw,
  FolderTree,
  ChevronDown,
  ExternalLink,
  ShieldCheck,
  Link2,
  RotateCcw,
  AlertTriangle,
  Archive,
  Undo2,
  X,
  MessageCircle,
  Paperclip,
  Phone
} from 'lucide-react';
import { ProjectInfo, ProjectFile, FileCategory, FileType, DocumentApprovalDecision, DocumentApprovalEntry } from '@/lib/construction-planning/types';
import { formatMumbaiDate } from '@/lib/common/date-format';
import { 
  fetchProjectFiles, 
  fetchProjectFilesWithStatus,
  softDeleteProjectFile,
  restoreProjectFile,
  permanentDeleteProjectFile,
  emptyRecycleBin,
  toggleStarProjectFile,
  fetchAvailableProjects,
  ProjectOption,
  resolveFileUrl,
  extractStoragePath,
  STORAGE_BUCKET,
  downloadProjectFile,
  updateProjectFileApproval,
  updateProjectFileDate
} from '@/lib/supabase/project-files';
import { supabase } from '@/lib/supabase/client';
import { useAuth } from '@/lib/supabase/auth-context';
import { fetchSubDocumentsCounts } from '@/lib/supabase/project-sub-documents';
import { UploadDocumentModal } from './UploadDocumentModal';
import { FilePreviewModal } from './FilePreviewModal';
import {
  fetchDropdownCategory,
  DEFAULT_DOCUMENT_CATEGORIES
} from '@/lib/supabase/category-services';
import { 
  DateFilterControl, 
  DateFilterState, 
  DEFAULT_DATE_FILTER, 
  matchesDateFilter, 
  isDateFilterActive 
} from '@/components/common/DateFilterControl';

interface FilesArchiveViewProps {
  project: ProjectInfo;
  projectId?: string;
  userEmail?: string;
  onOpenSitesManager?: () => void;
  initialCategory?: FileCategory | 'all';
  onCategoryChange?: (category: FileCategory | 'all') => void;
  onOpenQuotationBuilder?: () => void;
}

const BASE_CATEGORIES: { label: string; value: FileCategory | 'all' }[] = [
  { label: 'All Categories', value: 'all' },
  { label: 'Architectural Drawings', value: 'Architectural drawings' },
  { label: 'Structural & RCC Drawings', value: 'Structural and RCC drawings' },
  { label: 'MEP Drawings', value: 'MEP drawings' },
  { label: 'Contracts & Agreements', value: 'Contracts and agreements' },
  { label: 'Legal & Statutory', value: 'Legal and statutory documents' },
  { label: 'BOQs & Estimates', value: 'BOQs and cost estimates' },
  { label: 'Quotations & Purchase Orders', value: 'Quotations and purchase orders' },
  { label: 'Site Photographs', value: 'Site photographs and reports' },
  { label: 'Meeting Minutes (MoM)', value: 'Meeting minutes and correspondence' },
  { label: 'Quality & Handover', value: 'Quality, safety and handover documents' },
  { label: 'Project Info', value: 'Project information' },
];

export const FilesArchiveView: React.FC<FilesArchiveViewProps> = ({
  project,
  projectId = '',
  userEmail,
  onOpenSitesManager,
  initialCategory = 'all',
  onCategoryChange,
  onOpenQuotationBuilder,
}) => {
  const { session, user } = useAuth();
  // Main tab: Active Vault vs Recycle Bin
  const [activeTab, setActiveTab] = useState<'vault' | 'bin'>('vault');

  // Multi-user Document Approval Modal State
  const [approvalModalFile, setApprovalModalFile] = useState<ProjectFile | null>(null);
  const [isSavingApproval, setIsSavingApproval] = useState(false);

  // Safe Delete Confirmation Modal State (requires typing "DELETE")
  const [fileToDelete, setFileToDelete] = useState<ProjectFile | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [isDeletingFile, setIsDeletingFile] = useState(false);

  // Edit Document Date Modal State
  const [editingDateFile, setEditingDateFile] = useState<ProjectFile | null>(null);
  const [editingDateValue, setEditingDateValue] = useState('');
  const [isSavingDate, setIsSavingDate] = useState(false);

  const handleOpenEditDate = (file: ProjectFile) => {
    const istDate = file.created_at
      ? new Date(file.created_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
      : new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    setEditingDateFile(file);
    setEditingDateValue(istDate);
  };

  const handleSaveEditedDate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDateFile || !editingDateValue) return;
    setIsSavingDate(true);
    try {
      const newIso = new Date(`${editingDateValue}T12:00:00+05:30`).toISOString();
      const res = await updateProjectFileDate(editingDateFile.id, newIso);
      if (!res.error) {
        setActiveFiles((prev) =>
          prev
            .map((f) => (f.id === editingDateFile.id ? { ...f, created_at: newIso } : f))
            .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        );
        setToastMessage({
          text: `Updated date for "${editingDateFile.title}"`,
          type: 'success',
        });
        setEditingDateFile(null);
      } else {
        setToastMessage({ text: res.error, type: 'info' });
      }
    } finally {
      setIsSavingDate(false);
    }
  };

  const handleInitiateDelete = (file: ProjectFile) => {
    setFileToDelete(file);
    setDeleteConfirmText('');
  };

  const handleConfirmDeleteFile = async () => {
    if (!fileToDelete) return;
    if (deleteConfirmText.trim().toUpperCase() !== 'DELETE') return;
    setIsDeletingFile(true);
    try {
      await handleSoftDelete(fileToDelete);
      setFileToDelete(null);
      setDeleteConfirmText('');
    } finally {
      setIsDeletingFile(false);
    }
  };

  const currentUserId = user?.id || userEmail || 'anonymous';
  const currentUserEmailResolved = user?.email || userEmail || '';
  const currentUserDisplayName =
    (user?.user_metadata?.full_name as string) ||
    (user?.user_metadata?.name as string) ||
    (currentUserEmailResolved ? currentUserEmailResolved.split('@')[0] : 'Team Member');

  const handleSaveDocumentApproval = async (
    file: ProjectFile,
    decision: DocumentApprovalDecision | null
  ) => {
    setIsSavingApproval(true);
    try {
      const entry: DocumentApprovalEntry | null = decision
        ? {
            user_id: currentUserId,
            user_name: currentUserDisplayName,
            user_email: currentUserEmailResolved || undefined,
            decision,
            updated_at: new Date().toISOString(),
          }
        : null;

      const res = await updateProjectFileApproval(
        file.id,
        entry,
        currentUserId,
        currentUserEmailResolved
      );

      if (!res.error && res.data) {
        const updatedApprovals = res.data;
        const updatedStatus = (res.status || file.status) as any;
        setActiveFiles((prev) =>
          prev.map((f) =>
            f.id === file.id ? { ...f, approvals: updatedApprovals, status: updatedStatus } : f
          )
        );
        setApprovalModalFile((prev) =>
          prev && prev.id === file.id
            ? { ...prev, approvals: updatedApprovals, status: updatedStatus }
            : prev
        );
      }
    } finally {
      setIsSavingApproval(false);
    }
  };

  const [activeFiles, setActiveFiles] = useState<ProjectFile[]>([]);
  const [deletedFiles, setDeletedFiles] = useState<ProjectFile[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Available Projects (Foreign Keys) - Default to 'all' to show all construction sites
  const [availableProjects, setAvailableProjects] = useState<ProjectOption[]>([]);
  const [projectFilter, setProjectFilter] = useState<string>('all');

  // Dynamic Categories from Supabase category table
  const [dynamicCategories, setDynamicCategories] = useState<string[]>(DEFAULT_DOCUMENT_CATEGORIES);

  useEffect(() => {
    fetchDropdownCategory('document_category', DEFAULT_DOCUMENT_CATEGORIES).then((cats) => {
      if (cats && cats.length > 0) {
        setDynamicCategories(cats);
      }
    });
  }, []);

  const categoryOptions = useMemo(() => {
    const list: { label: string; value: FileCategory | 'all' }[] = [
      { label: 'All Categories', value: 'all' }
    ];
    const seen = new Set<string>(['all']);

    BASE_CATEGORIES.forEach(c => {
      if (c.value !== 'all') {
        list.push(c);
        seen.add(c.value);
      }
    });

    dynamicCategories.forEach(cat => {
      if (!seen.has(cat)) {
        list.push({ label: cat, value: cat as FileCategory });
        seen.add(cat);
      }
    });

    activeFiles.forEach(f => {
      if (f.category && !seen.has(f.category)) {
        list.push({ label: f.category, value: f.category as FileCategory });
        seen.add(f.category);
      }
    });

    return list;
  }, [dynamicCategories, activeFiles]);

  // Filters & State
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<FileCategory | 'all'>(initialCategory || 'all');
  const [selectedFileType, setSelectedFileType] = useState<FileType | 'all'>('all');
  const [onlyStarred, setOnlyStarred] = useState(false);
  const [dateFilter, setDateFilter] = useState<DateFilterState>(DEFAULT_DATE_FILTER);

  // Default to list / table format per user request
  const [viewMode, setViewMode] = useState<'grid' | 'table' | 'folder'>('table');
  const [activeFolderCategory, setActiveFolderCategory] = useState<string | null>(null);
  const [folderSearchQuery, setFolderSearchQuery] = useState('');
  const [folderFileType, setFolderFileType] = useState<FileType | 'all'>('all');

  // Sync selectedCategory whenever initialCategory prop changes from sidebar navigation
  useEffect(() => {
    if (initialCategory !== undefined) {
      setSelectedCategory(initialCategory);
    }
  }, [initialCategory]);

  const handleCategorySelect = (cat: FileCategory | 'all') => {
    setSelectedCategory(cat);
    if (onCategoryChange) {
      onCategoryChange(cat);
    }
  };

  // Modals
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [previewFile, setPreviewFile] = useState<ProjectFile | null>(null);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [previewInitialTab, setPreviewInitialTab] = useState<'viewer' | 'subdocs' | 'details'>('viewer');
  const [subDocsCounts, setSubDocsCounts] = useState<Record<string, number>>({});

  // Synced top + table horizontal scrollbar refs
  const topScrollRef = useRef<HTMLDivElement>(null);
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const [tableScrollWidth, setTableScrollWidth] = useState<number>(0);
  const isSyncingScrollRef = useRef<boolean>(false);

  const loadSubDocsCounts = async () => {
    try {
      const counts = await fetchSubDocumentsCounts();
      setSubDocsCounts(counts);
    } catch (err) {
      console.warn('Could not load sub-docs counts:', err);
    }
  };

  // Toast message
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'info'; undoAction?: () => void } | null>(null);

  // Active Dropdown Menu
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);

  // Load available projects
  useEffect(() => {
    async function loadProjectsList() {
      const projs = await fetchAvailableProjects();
      setAvailableProjects(projs);
    }
    loadProjectsList();
  }, []);

  // Load active and deleted files from Supabase
  const loadAllFiles = async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const targetProj = projectFilter === 'all' ? undefined : projectFilter;
      const [activeRes, deletedRes] = await Promise.all([
        fetchProjectFilesWithStatus(targetProj, false),
        fetchProjectFilesWithStatus(targetProj, true),
      ]);
      setActiveFiles(activeRes.data);
      setDeletedFiles(deletedRes.data);
      if (activeRes.error) {
        setLoadError(activeRes.error);
      }
      loadSubDocsCounts();
    } catch (err: any) {
      console.error('Error loading files:', err);
      setLoadError(err?.message || 'Network error while loading documents');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadAllFiles();
  }, [projectFilter, session?.access_token]);

  // Auto-dismiss toast after 4s
  useEffect(() => {
    if (toastMessage) {
      const timer = setTimeout(() => setToastMessage(null), 4000);
      return () => clearTimeout(timer);
    }
  }, [toastMessage]);

  // Handle Star Toggle
  const handleToggleStar = async (id: string, isStarred: boolean) => {
    setActiveFiles(prev => prev.map(f => f.id === id ? { ...f, is_starred: isStarred } : f));
    await toggleStarProjectFile(id, isStarred);
  };

  // Move to Recycle Bin (Soft Delete)
  const handleSoftDelete = async (file: ProjectFile) => {
    setActiveFiles(prev => prev.filter(f => f.id !== file.id));
    setDeletedFiles(prev => [{ ...file, is_deleted: true, deleted_at: new Date().toISOString() }, ...prev]);
    setActiveMenuId(null);

    setToastMessage({
      text: `Moved "${file.title}" to Recycle Bin`,
      type: 'info',
      undoAction: () => handleRestoreFile(file),
    });

    try {
      await softDeleteProjectFile(file.id);
    } catch (err) {
      console.error('Failed to move to bin:', err);
      loadAllFiles();
    }
  };

  // Restore from Recycle Bin
  const handleRestoreFile = async (file: ProjectFile) => {
    setDeletedFiles(prev => prev.filter(f => f.id !== file.id));
    setActiveFiles(prev => [{ ...file, is_deleted: false, deleted_at: undefined }, ...prev]);

    setToastMessage({
      text: `Restored "${file.title}" back to project vault!`,
      type: 'success',
    });

    try {
      await restoreProjectFile(file.id);
    } catch (err) {
      console.error('Failed to restore file:', err);
      loadAllFiles();
    }
  };

  // Permanent Delete
  const handlePermanentDelete = async (file: ProjectFile) => {
    if (!window.confirm(`Permanently delete "${file.title}"? This action cannot be undone.`)) return;
    setDeletedFiles(prev => prev.filter(f => f.id !== file.id));

    setToastMessage({
      text: `Permanently deleted "${file.title}"`,
      type: 'info',
    });

    try {
      await permanentDeleteProjectFile(file.id, file.storage_path || file.file_url);
    } catch (err) {
      console.error('Failed to purge file:', err);
      loadAllFiles();
    }
  };

  // Empty entire bin
  const handleEmptyBin = async () => {
    if (!window.confirm(`Are you sure you want to permanently delete all ${deletedFiles.length} items in the Recycle Bin?`)) return;
    setDeletedFiles([]);
    setToastMessage({
      text: 'Recycle Bin emptied successfully.',
      type: 'info',
    });
    try {
      await emptyRecycleBin(projectFilter === 'all' ? undefined : projectFilter);
    } catch (err) {
      console.error('Failed to empty bin:', err);
      loadAllFiles();
    }
  };

  // Current list based on activeTab
  const currentList = activeTab === 'vault' ? activeFiles : deletedFiles;

  // Filtered files
  const filteredFiles = useMemo(() => {
    return currentList.filter((file) => {
      // Search filter
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchesName = file.title.toLowerCase().includes(query) || file.file_name.toLowerCase().includes(query);
        const matchesDocNo = file.document_no.toLowerCase().includes(query);
        const matchesProject = file.project?.name?.toLowerCase().includes(query) || false;
        const matchesContractor = file.contractor_name?.toLowerCase().includes(query);
        const matchesFloor = file.building_floor?.toLowerCase().includes(query);
        const matchesTags = file.tags?.some(t => t.toLowerCase().includes(query));
        if (!matchesName && !matchesDocNo && !matchesProject && !matchesContractor && !matchesFloor && !matchesTags) {
          return false;
        }
      }

      // Category filter
      if (selectedCategory !== 'all' && file.category !== selectedCategory) {
        return false;
      }

      // File type filter
      if (selectedFileType !== 'all' && file.file_type !== selectedFileType) {
        return false;
      }

      // Starred filter
      if (onlyStarred && !file.is_starred) {
        return false;
      }

      // Universal Date Filter (Range or Particular Date)
      if (!matchesDateFilter(file.created_at, dateFilter)) {
        return false;
      }

      return true;
    }).sort((a, b) => {
      const timeA = new Date(a.created_at || 0).getTime();
      const timeB = new Date(b.created_at || 0).getTime();
      return timeB - timeA;
    });
  }, [currentList, searchQuery, selectedCategory, selectedFileType, onlyStarred, dateFilter]);

  // Storage calculation for active vault
  const totalStorageBytes = useMemo(() => {
    return activeFiles.reduce((acc, f) => acc + (f.file_size || 0), 0);
  }, [activeFiles]);

  const formatFileSize = (bytes: number): string => {
    if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${bytes} B`;
  };

  const getFileIcon = (type: FileType) => {
    switch (type) {
      case 'dwg':
        return (
          <img
            src="/document/Glossy Orange DWG File Icon.png"
            alt="DWG Drawing"
            className="w-full h-full object-contain drop-shadow-[0_4px_8px_rgba(245,158,11,0.4)] select-none pointer-events-none"
          />
        );
      case 'pdf':
        return (
          <img
            src="/document/Glossy Red PDF Document Icon.png"
            alt="PDF Document"
            className="w-full h-full object-contain drop-shadow-[0_4px_8px_rgba(239,68,68,0.4)] select-none pointer-events-none"
          />
        );
      default:
        return (
          <img
            src="/document/Glossy Blue Document File Icon.png"
            alt="Document File"
            className="w-full h-full object-contain drop-shadow-[0_4px_8px_rgba(59,130,246,0.4)] select-none pointer-events-none"
          />
        );
    }
  };

  const getFileBadge = (type: FileType) => {
    switch (type) {
      case 'dwg':
        return (
          <div className="w-9 h-9 sm:w-10 sm:h-10 shrink-0 flex items-center justify-center select-none group-hover:scale-110 transition-transform duration-200">
            <img
              src="/document/Glossy Orange DWG File Icon.png"
              alt="DWG Drawing"
              className="w-full h-full object-contain drop-shadow-[0_4px_10px_rgba(245,158,11,0.45)] select-none pointer-events-none"
            />
          </div>
        );
      case 'pdf':
        return (
          <div className="w-9 h-9 sm:w-10 sm:h-10 shrink-0 flex items-center justify-center select-none group-hover:scale-110 transition-transform duration-200">
            <img
              src="/document/Glossy Red PDF Document Icon.png"
              alt="PDF Document"
              className="w-full h-full object-contain drop-shadow-[0_4px_10px_rgba(239,68,68,0.45)] select-none pointer-events-none"
            />
          </div>
        );
      default:
        return (
          <div className="w-9 h-9 sm:w-10 sm:h-10 shrink-0 flex items-center justify-center select-none group-hover:scale-110 transition-transform duration-200">
            <img
              src="/document/Glossy Blue Document File Icon.png"
              alt="Document File"
              className="w-full h-full object-contain drop-shadow-[0_4px_10px_rgba(59,130,246,0.45)] select-none pointer-events-none"
            />
          </div>
        );
    }
  };

  const getCategoryFolderMeta = (categoryName: string) => {
    switch (categoryName) {
      case 'Architectural drawings':
        return { icon: Layers, tag: 'Architectural' };
      case 'Structural and RCC drawings':
        return { icon: HardHat, tag: 'Structural' };
      case 'MEP drawings':
        return { icon: Sparkles, tag: 'MEP Services' };
      case 'Site photographs and reports':
        return { icon: ImageIcon, tag: 'Site Photos' };
      case 'Contracts and agreements':
        return { icon: ShieldCheck, tag: 'Contracts' };
      case 'Legal and statutory documents':
        return { icon: FileText, tag: 'Compliance' };
      case 'BOQs and cost estimates':
        return { icon: FileSpreadsheet, tag: 'Commercial' };
      case 'Quotations and purchase orders':
        return { icon: FileSpreadsheet, tag: 'Procurement' };
      case 'Bills, invoices and payment records':
        return { icon: FileText, tag: 'Finance' };
      case 'Meeting minutes and correspondence':
        return { icon: User, tag: 'Meetings' };
      case 'Quality, safety and handover documents':
        return { icon: ShieldCheck, tag: 'Quality & Safety' };
      case 'Project information':
        return { icon: Building2, tag: 'Project Info' };
      default:
        return { icon: FolderKanban, tag: 'Documents' };
    }
  };

  // Category Folders for Desktop Folder View
  const categoryFolderList = useMemo(() => {
    const cats = categoryOptions.filter(c => c.value !== 'all');

    return cats.map(cat => {
      const allCategoryFiles = currentList.filter(f => {
        if (f.category !== cat.value) return false;
        if (onlyStarred && !f.is_starred) return false;
        if (!matchesDateFilter(f.created_at, dateFilter)) return false;
        return true;
      });

      const matchingFiles = searchQuery.trim()
        ? allCategoryFiles.filter(f => {
            const q = searchQuery.toLowerCase();
            return (
              f.title?.toLowerCase().includes(q) ||
              f.file_name?.toLowerCase().includes(q) ||
              f.document_no?.toLowerCase().includes(q) ||
              f.description?.toLowerCase().includes(q)
            );
          })
        : allCategoryFiles;

      const imageFiles = matchingFiles.filter(f => f.file_type === 'image' && f.file_url && !f.file_url.startsWith('blob:'));
      const dwgFiles = matchingFiles.filter(f => f.file_type === 'dwg');
      const pdfFiles = matchingFiles.filter(f => f.file_type === 'pdf');
      const spreadsheetFiles = matchingFiles.filter(f => f.file_type === 'spreadsheet');

      const imageThumbnails = imageFiles.slice(0, 4).map(f => resolveFileUrl(f.file_url));
      const totalBytes = matchingFiles.reduce((acc, f) => acc + (f.file_size || 0), 0);

      return {
        ...cat,
        files: matchingFiles,
        fileCount: matchingFiles.length,
        imageCount: imageFiles.length,
        dwgCount: dwgFiles.length,
        pdfCount: pdfFiles.length,
        spreadsheetCount: spreadsheetFiles.length,
        imageThumbnails,
        totalBytes,
      };
    }).filter(folder => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return folder.label.toLowerCase().includes(q) || folder.fileCount > 0;
      }
      return true;
    });
  }, [categoryOptions, currentList, searchQuery, onlyStarred, dateFilter]);

  // Active folder details when a category folder is opened
  const activeFolderData = useMemo(() => {
    if (!activeFolderCategory) return null;
    const folder = categoryFolderList.find(f => f.value === activeFolderCategory);
    if (!folder) {
      const files = currentList.filter(f => f.category === activeFolderCategory);
      const imageFiles = files.filter(f => f.file_type === 'image' && f.file_url && !f.file_url.startsWith('blob:'));
      return {
        label: activeFolderCategory,
        value: activeFolderCategory,
        files,
        fileCount: files.length,
        imageCount: imageFiles.length,
        dwgCount: files.filter(f => f.file_type === 'dwg').length,
        pdfCount: files.filter(f => f.file_type === 'pdf').length,
        spreadsheetCount: files.filter(f => f.file_type === 'spreadsheet').length,
        imageThumbnails: imageFiles.slice(0, 4).map(f => resolveFileUrl(f.file_url)),
        totalBytes: files.reduce((acc, f) => acc + (f.file_size || 0), 0)
      };
    }
    return folder;
  }, [activeFolderCategory, categoryFolderList, currentList]);

  // Sub-filter inside open folder
  const activeFolderFilteredFiles = useMemo(() => {
    if (!activeFolderData) return [];
    let files = activeFolderData.files;

    if (folderSearchQuery.trim()) {
      const q = folderSearchQuery.toLowerCase();
      files = files.filter(f => 
        f.title?.toLowerCase().includes(q) ||
        f.file_name?.toLowerCase().includes(q) ||
        f.document_no?.toLowerCase().includes(q) ||
        f.description?.toLowerCase().includes(q)
      );
    }

    if (folderFileType !== 'all') {
      files = files.filter(f => f.file_type === folderFileType);
    }

    return files;
  }, [activeFolderData, folderSearchQuery, folderFileType]);

  const handleDownloadFile = async (file: ProjectFile) => {
    await downloadProjectFile(file, (msg, type) => {
      setToastMessage({
        text: msg,
        type: type === 'warning' || type === 'error' ? 'info' : 'success',
      });
    });
  };

  const activeProjectDef = availableProjects.find(p => p.id === projectFilter);

  return (
    <div className="flex-1 flex flex-col min-w-0 bg-[#F5F6F8] min-h-[calc(100vh-64px)] p-3 sm:p-5 space-y-3 sm:space-y-4 pb-16">
      
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-3 px-4 py-3 rounded-xl bg-slate-900 text-white text-xs font-semibold shadow-2xl border border-slate-700 animate-in fade-in slide-in-from-bottom-2 duration-150">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMessage.text}</span>
          {toastMessage.undoAction && (
            <button
              type="button"
              onClick={toastMessage.undoAction}
              className="px-2 py-0.5 rounded bg-[#653ef1] hover:bg-[#592be8] text-white text-[11px] font-bold cursor-pointer"
            >
              Undo
            </button>
          )}
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            className="text-slate-400 hover:text-white ml-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 1. Top Executive Header Banner with Central 3D Vault Illustration & Actions */}
      <div className="relative rounded-3xl bg-white border border-slate-200/90 shadow-[0_4px_20px_rgba(0,0,0,0.03)] overflow-hidden p-4 sm:p-5">
        {/* Soft Violet/Lavender Ambient Radial Gradients */}
        <div className="absolute top-0 right-1/4 w-96 h-48 bg-gradient-to-b from-purple-500/[0.07] via-indigo-500/[0.04] to-transparent rounded-full blur-2xl pointer-events-none" />
        <div className="absolute -bottom-10 right-10 w-80 h-36 bg-gradient-to-t from-indigo-500/[0.06] to-transparent rounded-full blur-xl pointer-events-none" />

        {/* Ambient Wave SVG Ribbon in background */}
        <svg
          className="absolute -right-16 -top-12 w-[520px] h-[260px] text-purple-600/[0.05] pointer-events-none"
          viewBox="0 0 600 300"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            d="M0 120C120 70 240 180 360 130C480 80 540 160 600 120V300H0V120Z"
            fill="currentColor"
          />
        </svg>

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Left Column: Module Pill, Title & Subtitle */}
          <div className="max-w-xl">
            <div className="flex items-center gap-2 mb-2 flex-wrap">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-purple-50 border border-purple-200/80 shadow-2xs">
                <span className="w-2 h-2 rounded-full bg-[#653ef1] animate-pulse" />
                <span className="text-[11px] font-bold text-[#653ef1] uppercase tracking-wider font-mono">
                  MODULE 3 • PROJECT DOCUMENTS VAULT
                </span>
              </div>

              {/* Active Filter Project Pill */}
              <div className="flex items-center gap-1 text-[11px] font-mono font-bold px-2.5 py-1 rounded-full bg-[#653ef1]/10 text-[#653ef1] border border-[#653ef1]/25">
                <Link2 className="w-3 h-3 text-[#653ef1]" />
                <span>
                  {activeProjectDef ? activeProjectDef.name : 'All Projects (Multi-Site)'}
                </span>
              </div>
            </div>

            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight leading-tight flex items-center gap-2 flex-wrap">
              <span>Files &</span>
              <span className="bg-gradient-to-r from-[#6e46f2] via-[#653ef1] to-[#8b5cf6] bg-clip-text text-transparent">Documents</span>
              <span>Archive</span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 max-w-xl font-medium mt-1 leading-relaxed">
              Centralized document repository with instant in-app preview, foreign key isolation, and recycle bin restore.
            </p>
          </div>

          {/* Center Column: Grand 3D Purple Vault with File Badges */}
          <div className="hidden lg:flex items-center justify-center relative w-72 h-32 xl:w-80 xl:h-36 shrink-0 pointer-events-none select-none">
            {/* Ambient Purple Underglow Halo */}
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(147,51,234,0.3)_0%,rgba(99,102,241,0.15)_50%,transparent_75%)] rounded-full blur-xl" />
            <img
              src="/document/Glossy Purple Vault with File Badges.png"
              alt="Project Documents Vault"
              className="w-full h-full object-contain drop-shadow-[0_14px_28px_rgba(101,62,241,0.28)] hover:scale-105 transition-transform duration-500"
            />
          </div>

          {/* Right Column: Actions (Refresh, WhatsApp, + Upload Document) */}
          <div className="flex items-center gap-2.5 shrink-0 self-start lg:self-center">
            <button
              type="button"
              onClick={loadAllFiles}
              className="w-9 h-9 rounded-full bg-white border border-slate-200/90 hover:border-purple-300 text-slate-600 hover:text-[#653ef1] flex items-center justify-center shadow-2xs hover:shadow-xs transition-all cursor-pointer hover:scale-105 active:scale-95"
              title="Refresh Documents"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin text-[#653ef1]' : ''}`} />
            </button>

            {/* Quotation Builder button hidden for now per user request */}
            {/* {onOpenQuotationBuilder && (
              <button
                type="button"
                onClick={onOpenQuotationBuilder}
                className="h-9 px-4 rounded-full text-xs font-bold text-[#653ef1] bg-purple-50 border border-purple-200/90 hover:bg-purple-100 transition-all shadow-2xs hover:shadow-xs cursor-pointer flex items-center gap-2"
                title="Create Quotations on Letterhead in Word-like Builder"
              >
                <FileText className="w-4 h-4 text-[#653ef1]" />
                <span className="hidden sm:inline">Quotation Builder</span>
              </button>
            )} */}

            <button
              type="button"
              onClick={() => setIsUploadModalOpen(true)}
              className="shine-container shine-infinite h-9 px-5 rounded-full bg-gradient-to-r from-[#7b46f8] via-[#6338eb] to-[#5a24ea] hover:from-[#8855fa] hover:to-[#501fe0] text-white text-xs font-bold flex items-center gap-2 transition-all shadow-[0_4px_16px_rgba(99,56,235,0.4)] hover:shadow-[0_6px_22px_rgba(99,56,235,0.55)] cursor-pointer active:scale-95"
            >
              <Upload className="w-4 h-4 stroke-[2.4]" />
              <span>Upload Document</span>
            </button>
          </div>
        </div>
      </div>

      {/* 2. Top Summary KPI Cards (4 Ultra-Modern Cards with Full-Card Tinted Gradients Matching 3D Icons) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        {/* Card 1: Active Documents with Full-Card Lavender/Purple Gradient */}
        <div className="shine-container shine-hover bg-gradient-to-br from-[#faf7ff] via-[#f3eeff] to-[#ebe0ff] p-3 sm:p-3.5 rounded-3xl border border-[#ddd3fe] shadow-[0_4px_16px_rgba(109,40,217,0.05)] transition-all duration-300 hover:-translate-y-0.5 hover:border-[#c4b5fd] hover:shadow-[0_10px_24px_rgba(147,51,234,0.15)] flex flex-col justify-between min-h-[116px] sm:min-h-[120px] group relative overflow-hidden">
          {/* Vibrant Purple Floor Glow Pool */}
          <div className="absolute -bottom-2 -right-1 w-28 h-12 bg-[radial-gradient(ellipse_at_center,rgba(168,85,247,0.7)_0%,rgba(99,102,241,0.35)_45%,transparent_75%)] rounded-full blur-md pointer-events-none group-hover:scale-110 transition-transform" />

          {/* Top Row: Title */}
          <div className="flex items-center justify-between relative z-10">
            <span className="text-[11px] font-bold text-[#37246e] uppercase tracking-wider block">
              Active Documents
            </span>
          </div>

          {/* Bottom Row: Number on left, 3D Purple Stacked Folders on right */}
          <div className="flex items-end justify-between gap-1.5 mt-1.5 relative z-10">
            <div>
              <div className="text-2xl sm:text-[26px] font-black text-slate-900 tracking-tight leading-none font-numeric">
                {activeFiles.length}
              </div>
              <span className="text-[10.5px] text-slate-500 mt-1 block font-medium truncate">
                Project files in vault
              </span>
            </div>
            <div className="w-18 h-13 sm:w-20 sm:h-14 shrink-0 flex items-end justify-end">
              <img
                src="/document/Glossy Purple Stacked Folders.png"
                alt="Active Documents"
                className="w-full h-full object-contain drop-shadow-[0_8px_16px_rgba(147,51,234,0.45)] group-hover:scale-110 transition-transform duration-300 select-none pointer-events-none"
              />
            </div>
          </div>
        </div>

        {/* Card 2: Vault Storage with Full-Card Sky Blue Gradient */}
        <div className="shine-container shine-hover bg-gradient-to-br from-[#f2f8ff] via-[#e8f2ff] to-[#d9ebfe] p-3 sm:p-3.5 rounded-3xl border border-[#bedbfe] shadow-[0_4px_16px_rgba(37,99,235,0.05)] transition-all duration-300 hover:-translate-y-0.5 hover:border-[#93c5fd] hover:shadow-[0_10px_24px_rgba(59,130,246,0.15)] flex flex-col justify-between min-h-[116px] sm:min-h-[120px] group relative overflow-hidden">
          {/* Vibrant Sky Blue Floor Glow Pool */}
          <div className="absolute -bottom-2 -right-1 w-28 h-12 bg-[radial-gradient(ellipse_at_center,rgba(56,189,248,0.7)_0%,rgba(59,130,246,0.35)_45%,transparent_75%)] rounded-full blur-md pointer-events-none group-hover:scale-110 transition-transform" />

          {/* Top Row: Title */}
          <div className="flex items-center justify-between relative z-10">
            <span className="text-[11px] font-bold text-[#1e3a8a] uppercase tracking-wider block">
              Vault Storage
            </span>
          </div>

          {/* Bottom Row: Number on left, 3D Neon Database Stack on right */}
          <div className="flex items-end justify-between gap-1.5 mt-1.5 relative z-10">
            <div>
              <div className="text-2xl sm:text-[26px] font-black text-[#1d4ed8] font-mono tracking-tight leading-none">
                {formatFileSize(totalStorageBytes)}
              </div>
              <span className="text-[10.5px] text-slate-500 mt-1 block font-medium truncate">
                Total space used
              </span>
            </div>
            <div className="w-18 h-13 sm:w-20 sm:h-14 shrink-0 flex items-end justify-end">
              <img
                src="/document/Glossy Neon Database Stack.png"
                alt="Vault Storage"
                className="w-full h-full object-contain drop-shadow-[0_8px_16px_rgba(59,130,246,0.45)] group-hover:scale-110 transition-transform duration-300 select-none pointer-events-none"
              />
            </div>
          </div>
        </div>

        {/* Card 3: Drawings & Technical with Full-Card Warm Amber/Peach Gradient */}
        <div className="shine-container shine-hover bg-gradient-to-br from-[#fffdf5] via-[#fff5ea] to-[#ffe5d0] p-3 sm:p-3.5 rounded-3xl border border-[#fed7aa] shadow-[0_4px_16px_rgba(245,158,11,0.05)] transition-all duration-300 hover:-translate-y-0.5 hover:border-[#fdba74] hover:shadow-[0_10px_24px_rgba(245,158,11,0.18)] flex flex-col justify-between min-h-[116px] sm:min-h-[120px] group relative overflow-hidden">
          {/* Vibrant Warm Amber Floor Glow Pool */}
          <div className="absolute -bottom-2 -right-1 w-28 h-12 bg-[radial-gradient(ellipse_at_center,rgba(245,158,11,0.7)_0%,rgba(239,68,68,0.35)_45%,transparent_75%)] rounded-full blur-md pointer-events-none group-hover:scale-110 transition-transform" />

          {/* Top Row: Title */}
          <div className="flex items-center justify-between relative z-10">
            <span className="text-[11px] font-bold text-[#9a3412] uppercase tracking-wider block">
              Drawings & Technical
            </span>
          </div>

          {/* Bottom Row: Number on left, 3D Geometry Compass on right */}
          <div className="flex items-end justify-between gap-1.5 mt-1.5 relative z-10">
            <div>
              <div className="text-2xl sm:text-[26px] font-black text-slate-900 tracking-tight leading-none font-numeric">
                {activeFiles.filter(f => f.category.includes('drawings') || f.file_type === 'dwg').length}
              </div>
              <span className="text-[10.5px] text-slate-500 mt-1 block font-medium truncate">
                DWG, Plans & Technical Files
              </span>
            </div>
            <div className="w-18 h-13 sm:w-20 sm:h-14 shrink-0 flex items-end justify-end">
              <img
                src="/document/Glossy Orange and Purple Geometry Compass.png"
                alt="Drawings & Technical"
                className="w-full h-full object-contain drop-shadow-[0_8px_16px_rgba(245,158,11,0.45)] group-hover:scale-110 transition-transform duration-300 select-none pointer-events-none"
              />
            </div>
          </div>
        </div>

        {/* Card 4: In Recycle Bin with Full-Card Mint/Emerald Gradient */}
        <div 
          onClick={() => setActiveTab('bin')}
          className="shine-container shine-hover bg-gradient-to-br from-[#f0fdf5] via-[#e6f9ee] to-[#d2f7e2] p-3 sm:p-3.5 rounded-3xl border border-[#baf2cf] shadow-[0_4px_16px_rgba(16,185,129,0.05)] cursor-pointer transition-all duration-300 hover:-translate-y-0.5 hover:border-[#86efac] hover:shadow-[0_10px_24px_rgba(16,185,129,0.15)] flex flex-col justify-between min-h-[116px] sm:min-h-[120px] group relative overflow-hidden"
        >
          {/* Brilliant Emerald Green Floor Glow Pool */}
          <div className="absolute -bottom-2 -right-1 w-28 h-12 bg-[radial-gradient(ellipse_at_center,rgba(34,197,94,0.75)_0%,rgba(16,185,129,0.35)_45%,transparent_75%)] rounded-full blur-md pointer-events-none group-hover:scale-110 transition-transform" />

          {/* Top Row: Title */}
          <div className="flex items-center justify-between relative z-10">
            <span className="text-[11px] font-bold text-[#065f46] uppercase tracking-wider block">
              In Recycle Bin
            </span>
          </div>

          {/* Bottom Row: Number on left, 3D Green Recycling Bin on right */}
          <div className="flex items-end justify-between gap-1.5 mt-1.5 relative z-10">
            <div>
              <div className="text-2xl sm:text-[26px] font-black text-slate-900 tracking-tight leading-none font-numeric">
                {deletedFiles.length} Files
              </div>
              <span className="text-[10.5px] text-slate-500 mt-1 block font-medium truncate">
                Deleted files (restore anytime)
              </span>
            </div>
            <div className="w-18 h-13 sm:w-20 sm:h-14 shrink-0 flex items-end justify-end">
              <img
                src="/document/Glossy Green Recycling Bin Icon.png"
                alt="In Recycle Bin"
                className="w-full h-full object-contain drop-shadow-[0_8px_16px_rgba(16,185,129,0.45)] group-hover:scale-110 transition-transform duration-300 select-none pointer-events-none"
              />
            </div>
          </div>
        </div>
      </div>

      {/* 3. Navigation Sub-Tabs Ribbon */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('vault')}
          className={`flex items-center gap-2 px-4 py-2 rounded-full text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'vault'
              ? 'bg-gradient-to-r from-[#6e46f2] to-[#592be8] text-white shadow-md shadow-purple-500/25'
              : 'bg-white text-slate-700 hover:text-slate-900 border border-slate-200/90 shadow-2xs hover:bg-slate-50'
          }`}
        >
          <FolderKanban className="w-3.5 h-3.5" />
          <span>Active Vault ({activeFiles.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('bin')}
          className={`flex items-center gap-2 px-4 py-2 rounded-full text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'bin'
              ? 'bg-gradient-to-r from-rose-600 to-rose-700 text-white shadow-md shadow-rose-500/25'
              : 'bg-white text-slate-700 hover:text-rose-600 border border-slate-200/90 shadow-2xs hover:bg-rose-50/50'
          }`}
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>Recycle Bin ({deletedFiles.length})</span>
        </button>
      </div>

      {/* Main Content Area - 100% Full Width */}
      <div className="w-full space-y-3 sm:space-y-4">
        
        {/* Recycle Bin Notice Banner when on Bin Tab */}
        {activeTab === 'bin' && (
          <div className="bg-rose-50 border border-rose-200 rounded-xl p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 animate-in fade-in duration-200">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs font-bold text-rose-900">Recycle Bin (Deleted Documents)</h3>
                <p className="text-[11px] text-rose-700">
                  Files deleted by the owner are saved here. You can click "Restore" to recover any file back to its project vault.
                </p>
              </div>
            </div>

            {deletedFiles.length > 0 && (
              <button
                type="button"
                onClick={handleEmptyBin}
                className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold transition-colors shadow-xs shrink-0 cursor-pointer"
              >
                Empty Recycle Bin
              </button>
            )}
          </div>
        )}

        {/* Controls: Search, Project Foreign Key Filter, Category & View Toggle Bar */}
        <div className="bg-white rounded-2xl border border-slate-200/90 p-2 sm:p-2.5 shadow-2xs flex flex-wrap items-center justify-between gap-2.5">
          
          {/* 1. Search Input */}
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by file name, doc code, project, tags..."
              className="w-full text-xs pl-9 pr-4 py-2 rounded-xl border border-slate-200/90 focus:outline-none focus:ring-2 focus:ring-[#653ef1]/20 focus:border-[#653ef1] transition-all placeholder:text-slate-400"
            />
          </div>

          {/* 2. Project Foreign Key Selector Filter */}
          <div className="shrink-0">
            <div className="flex items-center gap-1.5 border border-[#ddd4ff] bg-[#f0ecff] text-[#6338eb] rounded-xl px-3 py-1.5 shadow-2xs">
              <Building2 className="w-3.5 h-3.5 text-[#6338eb] shrink-0" />
              <select
                value={projectFilter}
                onChange={(e) => setProjectFilter(e.target.value)}
                className="text-xs bg-transparent font-bold text-[#6338eb] focus:outline-none cursor-pointer"
                title="Filter documents by construction project foreign key"
              >
                <option value="all">🏢 All Construction Sites (All Documents)</option>
                {availableProjects.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 3. Category Dropdown */}
          <div className="shrink-0">
            <select
              value={selectedCategory}
              onChange={(e) => handleCategorySelect(e.target.value as FileCategory | 'all')}
              className="w-full md:w-auto text-xs px-3 py-2 rounded-xl border border-slate-200/90 bg-white font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#653ef1]/20 focus:border-[#653ef1] cursor-pointer"
            >
              {categoryOptions.map(c => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          {/* 3b. Universal Date Filter: Start & End Date (Range) + Particular Date */}
          <div className="shrink-0">
            <DateFilterControl
              value={dateFilter}
              onChange={setDateFilter}
              label="Upload Date"
            />
          </div>

          {/* 4. File Type Filter Pills */}
          <div className="flex items-center gap-1 overflow-x-auto pb-1 md:pb-0">
            {(['all', 'pdf', 'image', 'spreadsheet', 'dwg'] as const).map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setSelectedFileType(type)}
                className={`text-xs px-3 py-1.5 rounded-xl font-bold transition-all shrink-0 cursor-pointer ${
                  selectedFileType === type
                    ? 'bg-gradient-to-r from-[#6e46f2] to-[#592be8] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/90'
                }`}
              >
                {type === 'all' ? 'All Types' : type.toUpperCase()}
              </button>
            ))}

            {/* Starred Filter Button */}
            {activeTab === 'vault' && (
              <button
                type="button"
                onClick={() => setOnlyStarred(!onlyStarred)}
                className={`p-1.5 rounded-xl border transition-colors shrink-0 cursor-pointer ${
                  onlyStarred
                    ? 'bg-amber-50 text-amber-500 border-amber-200'
                    : 'text-slate-400 hover:text-slate-700 border-slate-200'
                }`}
                title="Starred Files Only"
              >
                <Star className={`w-4 h-4 ${onlyStarred ? 'fill-amber-400' : ''}`} />
              </button>
            )}
          </div>

          {/* 5. View Mode Toggle (Folder vs Grid vs Table) */}
          <div className="flex items-center border border-slate-200/90 rounded-xl p-0.5 bg-slate-50 shrink-0 self-end md:self-auto gap-0.5">
            <button
              type="button"
              onClick={() => {
                setViewMode('folder');
                setActiveFolderCategory(null);
              }}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg transition-all cursor-pointer text-xs ${
                viewMode === 'folder'
                  ? 'bg-white text-[#653ef1] shadow-2xs font-bold border border-[#653ef1]/20'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
              title="Desktop Folders View"
            >
              <Folder className="w-3.5 h-3.5 text-[#653ef1]" />
              <span className="hidden sm:inline">Folders</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                viewMode === 'grid' ? 'bg-white text-[#653ef1] shadow-2xs font-bold' : 'text-slate-400 hover:text-slate-700'
              }`}
              title="Grid Cards View"
            >
              <Grid className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                viewMode === 'table' ? 'bg-white text-[#653ef1] shadow-2xs font-bold' : 'text-slate-400 hover:text-slate-700'
              }`}
              title="Compact Table View"
            >
              <List className="w-4 h-4" />
            </button>
          </div>

        </div>

        {/* Loading State */}
        {isLoading && (
          <div className="p-12 text-center bg-white rounded-xl border border-slate-200">
            <div className="w-8 h-8 border-3 border-[#653ef1]/20 border-t-[#653ef1] rounded-full animate-spin mx-auto mb-3" />
            <p className="text-xs font-semibold text-slate-500">Loading files from database...</p>
          </div>
        )}

        {/* Visible Error State (helpful on mobile where console is hidden) */}
        {!isLoading && loadError && (
          <div className="p-6 sm:p-8 text-center bg-rose-50/70 rounded-xl border border-rose-200 space-y-3">
            <div className="w-11 h-11 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-bold text-rose-900">
              Could Not Load Documents
            </h3>
            <p className="text-xs text-rose-700 max-w-md mx-auto break-words font-mono bg-white/80 px-3 py-2 rounded-lg border border-rose-200">
              {loadError}
            </p>
            <button
              type="button"
              onClick={loadAllFiles}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry Loading</span>
            </button>
          </div>
        )}

        {/* Empty State */}
        {!isLoading && !loadError && viewMode !== 'folder' && filteredFiles.length === 0 && (
          <div className="p-12 text-center bg-white rounded-xl border border-slate-200 space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-slate-50 text-slate-400 flex items-center justify-center mx-auto">
              {activeTab === 'bin' ? <Trash2 className="w-6 h-6 text-slate-400" /> : <FolderKanban className="w-6 h-6 text-[#653ef1]" />}
            </div>
            <h3 className="text-sm font-bold text-slate-800">
              {activeTab === 'bin' ? 'Recycle Bin is Empty' : 'No Documents Found'}
            </h3>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              {activeTab === 'bin' 
                ? 'There are no deleted files in the bin. Any files you delete will be kept here safely so you can restore them.'
                : activeFiles.length > 0
                  ? `${activeFiles.length} document(s) loaded, but hidden by active filters (Category, Search, or Date).`
                  : 'No documents matched the selected filters. Click "+ Upload Document" to add files.'}
            </p>
            {activeTab === 'vault' && (
              <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
                {activeFiles.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      handleCategorySelect('all');
                      setSelectedFileType('all');
                      setOnlyStarred(false);
                      setDateFilter(DEFAULT_DATE_FILTER);
                      setProjectFilter('all');
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-[#653ef1] bg-purple-50 hover:bg-purple-100 border border-purple-200 transition-all cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Clear All Filters</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={loadAllFiles}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 transition-all cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsUploadModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-[#6e46f2] via-[#653ef1] to-[#592be8] hover:from-[#764ff5] hover:to-[#5022e3] transition-all shadow-sm shadow-[#653ef1]/25 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload Document</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* 1. GRID CARDS VIEW - Full-Width Multi-Column Grid */}
        {!isLoading && viewMode === 'grid' && filteredFiles.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-4 w-full">
            {filteredFiles.map((file) => (
              <div
                key={file.id}
                className={`bg-white rounded-xl border transition-all flex flex-col justify-between overflow-hidden group relative ${
                  activeTab === 'bin' ? 'border-rose-200 bg-rose-50/20' : 'border-slate-200 hover:border-[#653ef1]/30 hover:shadow-md'
                }`}
              >
                {/* Card Top: Icon, Document No & Actions */}
                <div className="p-4 pb-3">
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-10 h-10 shrink-0 flex items-center justify-center group-hover:scale-110 transition-transform duration-200">
                        {getFileIcon(file.file_type)}
                      </div>
                      <div className="min-w-0">
                        <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#653ef1]/10 text-[#653ef1] border border-[#653ef1]/20 block truncate max-w-[130px]">
                          {file.document_no}
                        </span>
                        <span className="text-[11px] text-slate-400 block truncate font-mono">
                          {formatFileSize(file.file_size)} • {file.version}
                        </span>
                      </div>
                    </div>

                    {/* Star & Actions Menu for active vault */}
                    {activeTab === 'vault' ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleToggleStar(file.id, !file.is_starred)}
                          className={`p-1 rounded-md transition-colors cursor-pointer ${
                            file.is_starred ? 'text-amber-500' : 'text-slate-300 hover:text-slate-600'
                          }`}
                          title={file.is_starred ? 'Starred' : 'Star'}
                        >
                          <Star className={`w-3.5 h-3.5 ${file.is_starred ? 'fill-amber-400' : ''}`} />
                        </button>

                        <div className="relative">
                          <button
                            type="button"
                            onClick={() => setActiveMenuId(activeMenuId === file.id ? null : file.id)}
                            className="p-1 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100 cursor-pointer"
                          >
                            <MoreVertical className="w-3.5 h-3.5" />
                          </button>

                          {/* Dropdown Menu */}
                          {activeMenuId === file.id && (
                            <div 
                              className="absolute right-0 top-7 w-40 bg-white border border-slate-200 rounded-xl shadow-lg py-1 z-30 animate-in fade-in zoom-in-95"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setPreviewFile(file);
                                  setIsPreviewOpen(true);
                                  setActiveMenuId(null);
                                }}
                                className="w-full px-3 py-1.5 text-xs text-left text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5 text-slate-400" />
                                <span>Preview In-App</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  handleDownloadFile(file);
                                  setActiveMenuId(null);
                                }}
                                className="w-full px-3 py-1.5 text-xs text-left text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5 text-slate-400" />
                                <span>Download</span>
                              </button>
                              <div className="my-1 border-t border-slate-100" />
                              <button
                                type="button"
                                onClick={() => handleInitiateDelete(file)}
                                className="w-full px-3 py-1.5 text-xs text-left text-rose-600 hover:bg-rose-50 flex items-center gap-2 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                                <span>Move to Bin</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    ) : (
                      // Bin Actions: Restore
                      <button
                        type="button"
                        onClick={() => handleRestoreFile(file)}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#653ef1]/10 hover:bg-[#653ef1]/20 text-[#653ef1] font-bold text-xs border border-[#653ef1]/20 transition-colors cursor-pointer"
                        title="Restore back to project vault"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Restore</span>
                      </button>
                    )}
                  </div>

                  {/* Relational Foreign Key Project Tag */}
                  <div className="flex items-center gap-1.5 mb-2">
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md truncate max-w-full">
                      <Building2 className="w-3 h-3 text-[#653ef1] shrink-0" />
                      <span className="truncate">
                        {file.project ? file.project.name : project.name}
                      </span>
                    </span>
                  </div>

                  {/* Title & Category */}
                  <h4 
                    onClick={() => {
                      setPreviewFile(file);
                      setIsPreviewOpen(true);
                    }}
                    className="text-xs font-bold text-slate-900 group-hover:text-[#653ef1] transition-colors cursor-pointer line-clamp-1 mb-1"
                    title={file.title}
                  >
                    {file.title}
                  </h4>

                  <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                    <span 
                      className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-700 bg-slate-100 border border-slate-200/80 px-2 py-0.5 rounded-md truncate max-w-[150px]"
                      title={file.project?.name || project.name || 'Site'}
                    >
                      <Building2 className="w-3 h-3 text-[#653ef1] shrink-0" />
                      <span className="truncate">{file.project?.name || project.name || 'Site'}</span>
                    </span>
                    <span className="inline-block text-[10px] font-semibold text-[#653ef1] bg-[#653ef1]/10 border border-[#653ef1]/20 px-2 py-0.5 rounded-md truncate max-w-[140px]">
                      {file.category}
                    </span>
                    {Boolean(subDocsCounts[file.id]) && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPreviewFile(file);
                          setPreviewInitialTab('subdocs');
                          setIsPreviewOpen(true);
                        }}
                        className="inline-flex items-center gap-1 text-[10px] font-bold text-purple-700 bg-purple-50 border border-purple-200/80 px-2 py-0.5 rounded-md hover:bg-purple-100 transition-colors cursor-pointer"
                        title="View sub-documents & attached notes"
                      >
                        <Paperclip className="w-2.5 h-2.5" />
                        <span>{subDocsCounts[file.id]} sub-doc{subDocsCounts[file.id] > 1 ? 's' : ''}</span>
                      </button>
                    )}
                  </div>

                  {/* Image Preview Thumbnail if Image File */}
                  {file.file_type === 'image' && (
                    <div 
                      onClick={() => {
                        setPreviewFile(file);
                        setIsPreviewOpen(true);
                      }}
                      className="w-full h-36 bg-slate-100 rounded-lg overflow-hidden my-2 relative cursor-pointer border border-slate-200/60 flex items-center justify-center group/img"
                    >
                      {file.file_url && !file.file_url.startsWith('blob:') ? (
                        <img 
                          src={resolveFileUrl(file.file_url)} 
                          alt={file.title} 
                          className="w-full h-full object-cover group-hover/img:scale-105 transition-transform duration-200"
                          onError={(e) => {
                            const img = e.currentTarget;
                            if (!img.dataset.retried) {
                              img.dataset.retried = '1';
                              const sep = img.src.includes('?') ? '&' : '?';
                              img.src = `${img.src}${sep}retry=${Date.now()}`;
                              return;
                            }
                            img.style.display = 'none';
                          }}
                        />
                      ) : (
                        <div className="flex flex-col items-center justify-center p-3 text-slate-400">
                          <ImageIcon className="w-8 h-8 text-purple-400 mb-1" />
                          <span className="text-[10px] font-medium text-slate-500">Site Photo</span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Description preview */}
                  {file.description && (
                    <p className="text-[11px] text-slate-500 mt-2 line-clamp-2 leading-relaxed">
                      {file.description}
                    </p>
                  )}
                </div>

                {/* Card Footer: Metadata Chips & Preview / Restore Actions */}
                <div className="px-4 py-2.5 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                  <div className="flex items-center gap-2 truncate">
                    {file.building_floor && (
                      <span className="truncate font-medium text-slate-600">
                        📍 {file.building_floor}
                      </span>
                    )}
                    {file.contractor_name && !file.building_floor && (
                      <span className="truncate font-medium text-slate-600">
                        👤 {file.contractor_name}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {activeTab === 'vault' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewFile(file);
                            setIsPreviewOpen(true);
                          }}
                          className="text-xs font-bold text-[#653ef1] hover:text-[#5022e3] flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>View In-App</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleInitiateDelete(file)}
                          className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors cursor-pointer"
                          title="Move to Recycle Bin"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => handleRestoreFile(file)}
                          className="text-xs font-bold text-[#653ef1] hover:text-[#5022e3] flex items-center gap-1 bg-[#653ef1]/10 hover:bg-[#653ef1]/20 px-2 py-1 rounded-md border border-[#653ef1]/20 cursor-pointer transition-colors"
                          title="Restore back to project vault"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Restore</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePermanentDelete(file)}
                          className="text-xs font-bold text-rose-600 hover:text-rose-800 flex items-center gap-1 cursor-pointer p-1"
                          title="Delete permanently"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Purge</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* 2. COMPACT TABLE VIEW */}
        {!isLoading && viewMode === 'table' && filteredFiles.length > 0 && (
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
            {/* Top Horizontal Scrollbar (visible when columns overflow horizontally) */}
            <div
              ref={topScrollRef}
              onScroll={() => {
                if (isSyncingScrollRef.current) return;
                if (tableScrollRef.current && topScrollRef.current) {
                  isSyncingScrollRef.current = true;
                  tableScrollRef.current.scrollLeft = topScrollRef.current.scrollLeft;
                  requestAnimationFrame(() => {
                    isSyncingScrollRef.current = false;
                  });
                }
              }}
              className="w-full overflow-x-auto overflow-y-hidden border-b border-slate-100 bg-slate-50/60"
            >
              <div style={{ width: tableScrollWidth || '100%', height: 1 }} />
            </div>

            <div
              ref={(el) => {
                tableScrollRef.current = el;
                if (el && el.scrollWidth !== tableScrollWidth) {
                  setTableScrollWidth(el.scrollWidth);
                }
              }}
              onScroll={() => {
                if (isSyncingScrollRef.current) return;
                if (topScrollRef.current && tableScrollRef.current) {
                  isSyncingScrollRef.current = true;
                  topScrollRef.current.scrollLeft = tableScrollRef.current.scrollLeft;
                  requestAnimationFrame(() => {
                    isSyncingScrollRef.current = false;
                  });
                }
              }}
              className="w-full overflow-x-auto overflow-y-auto max-h-[calc(100vh-280px)]"
            >
              <table className="w-full min-w-[740px] text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 shadow-2xs">
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                    <th className="py-2.5 pl-3 pr-2 w-10 text-center">Sr.</th>
                    <th className="py-2.5 px-2">Date</th>
                    <th className="py-2.5 px-2">Project</th>
                    <th className="py-2.5 px-2">Document Title & File</th>
                    <th className="py-2.5 px-2">Category</th>
                    <th className="py-2.5 px-2 hidden lg:table-cell">Size</th>
                    <th className="py-2.5 px-2 hidden md:table-cell">Approvals</th>
                    <th className="py-2.5 pl-2 pr-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredFiles.map((file, idx) => (
                    <tr 
                      key={file.id} 
                      className="hover:bg-slate-50/70 transition-colors group cursor-pointer"
                      onClick={() => {
                        setPreviewFile(file);
                        setIsPreviewOpen(true);
                      }}
                    >
                      {/* Serial Number */}
                      <td className="py-2.5 px-2.5 text-center font-mono font-semibold text-slate-500">
                        {idx + 1}
                      </td>

                      {/* Upload Date (Click to edit) */}
                      <td
                        className="py-2.5 px-2.5 whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => handleOpenEditDate(file)}
                          className="text-xs font-semibold text-slate-800 hover:text-[#653ef1] flex items-center gap-1.5 px-1.5 py-1 -mx-1.5 rounded-lg hover:bg-purple-50 transition-colors cursor-pointer group/date"
                          title="Click to change document date"
                        >
                          <Calendar className="w-3.5 h-3.5 text-[#653ef1] shrink-0" />
                          <span>{formatMumbaiDate(file.created_at)}</span>
                        </button>
                      </td>

                      {/* Project / Construction Site Tag */}
                      <td className="py-2.5 px-2.5 font-semibold text-slate-700">
                        <span 
                          className="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-full bg-purple-50 text-[#653ef1] border border-purple-200/80 max-w-[160px] truncate shadow-2xs"
                          title={file.project?.name || project.name || 'Site'}
                        >
                          <Building2 className="w-3.5 h-3.5 text-[#653ef1] shrink-0" />
                          <span className="truncate">{file.project ? file.project.name : (project.name || 'Site')}</span>
                        </span>
                      </td>

                      {/* Title & File Name */}
                      <td className="py-2.5 px-2.5 max-w-[240px]">
                        <div className="flex items-center gap-2">
                          {getFileBadge(file.file_type)}
                          <div className="min-w-0">
                            <span className="font-bold text-slate-900 block truncate group-hover:text-[#653ef1] transition-colors">
                              {file.title}
                            </span>
                            <span className="text-[11px] text-slate-400 font-mono block truncate">
                              {file.file_name}
                            </span>
                            {(!file.file_url || file.file_url.startsWith('blob:')) && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md mt-1 mr-1">
                                <AlertTriangle className="w-2.5 h-2.5" />
                                <span>Needs Re-upload</span>
                              </span>
                            )}
                            {Boolean(subDocsCounts[file.id]) && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setPreviewFile(file);
                                  setPreviewInitialTab('subdocs');
                                  setIsPreviewOpen(true);
                                }}
                                className="inline-flex items-center gap-1 text-[10px] font-bold text-purple-700 bg-purple-50 border border-purple-200/80 px-2 py-0.5 rounded-md hover:bg-purple-100 transition-colors cursor-pointer mt-1"
                                title="View attached sub-documents & notes"
                              >
                                <Paperclip className="w-2.5 h-2.5" />
                                <span>{subDocsCounts[file.id]} sub-doc{subDocsCounts[file.id] > 1 ? 's' : ''}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Category */}
                      <td className="py-2.5 px-2.5 text-slate-600 font-medium">
                        <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-xl bg-purple-50/60 border border-purple-100 text-[11px] font-bold text-slate-700 max-w-[160px] truncate">
                          <Layers className="w-3.5 h-3.5 text-[#653ef1] shrink-0" />
                          <span className="truncate">{file.category}</span>
                        </span>
                      </td>

                      {/* Size */}
                      <td className="py-2.5 px-2 font-mono text-slate-500 hidden lg:table-cell whitespace-nowrap">
                        {formatFileSize(file.file_size)}
                      </td>

                      {/* Approvals (Multi-User Review & Sign-off) */}
                      <td
                        className="py-2.5 px-2.5 hidden md:table-cell"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {(() => {
                          const list = Array.isArray(file.approvals) ? file.approvals : [];
                          const approvedList = list.filter((a) => a.decision === 'approved');
                          const rejectedList = list.filter((a) => a.decision === 'rejected');
                          const notReqList = list.filter((a) => a.decision === 'not_required');

                          return (
                            <button
                              type="button"
                              onClick={() => setApprovalModalFile(file)}
                              className="text-left group/app cursor-pointer flex flex-col gap-1"
                              title="Click to mark Approved / Rejected / Approval Not Required or view all user marks"
                            >
                              {list.length === 0 ? (
                                <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 group-hover/app:border-purple-300 group-hover/app:bg-purple-50 group-hover/app:text-purple-700 transition-colors">
                                  <Clock className="w-3 h-3" />
                                  <span>Mark Approval</span>
                                </span>
                              ) : (
                                <>
                                  <div className="flex flex-wrap items-center gap-1">
                                    {approvedList.length > 0 && (
                                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#e6f9ed] text-[#16a34a] border border-[#b8f0ca]">
                                        <CheckCircle2 className="w-2.5 h-2.5 stroke-[2.3]" />
                                        <span>Approved ({approvedList.length})</span>
                                      </span>
                                    )}
                                    {rejectedList.length > 0 && (
                                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                                        <X className="w-2.5 h-2.5 stroke-[2.5]" />
                                        <span>Rejected ({rejectedList.length})</span>
                                      </span>
                                    )}
                                    {notReqList.length > 0 && (
                                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                                        <ShieldCheck className="w-2.5 h-2.5" />
                                        <span>Not Req. ({notReqList.length})</span>
                                      </span>
                                    )}
                                  </div>
                                  <span className="text-[10px] text-slate-500 truncate max-w-[170px] group-hover/app:text-[#653ef1]">
                                    By {list.slice(0, 2).map((a) => a.user_name).join(', ')}
                                    {list.length > 2 ? ` +${list.length - 2}` : ''}
                                  </span>
                                </>
                              )}
                            </button>
                          );
                        })()}
                      </td>

                      {/* Actions */}
                      <td className="py-2.5 pl-2 pr-5 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        {activeTab === 'vault' ? (
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleToggleStar(file.id, !file.is_starred)}
                              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                                file.is_starred ? 'text-amber-500' : 'text-slate-300 hover:text-slate-600'
                              }`}
                              title="Star"
                            >
                              <Star className={`w-3.5 h-3.5 ${file.is_starred ? 'fill-amber-400' : ''}`} />
                            </button>

                            <button
                              type="button"
                              onClick={() => handleDownloadFile(file)}
                              className="p-1.5 text-slate-400 hover:text-[#653ef1] hover:bg-[#653ef1]/10 rounded-md transition-colors cursor-pointer"
                              title="Download"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setPreviewFile(file);
                                setPreviewInitialTab('subdocs');
                                setIsPreviewOpen(true);
                              }}
                              className="p-1.5 text-slate-400 hover:text-purple-700 hover:bg-purple-50 rounded-md transition-colors cursor-pointer relative"
                              title="Sub-Documents & Attached Notes"
                            >
                              <Paperclip className="w-3.5 h-3.5" />
                              {Boolean(subDocsCounts[file.id]) && (
                                <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-[#653ef1] text-white text-[8px] font-bold flex items-center justify-center">
                                  {subDocsCounts[file.id]}
                                </span>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => handleInitiateDelete(file)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors cursor-pointer"
                              title="Move to Recycle Bin"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => handleRestoreFile(file)}
                              className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#653ef1]/10 hover:bg-[#653ef1]/20 text-[#653ef1] font-bold text-xs border border-[#653ef1]/20 transition-colors cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Restore</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handlePermanentDelete(file)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors cursor-pointer"
                              title="Permanently Delete"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 3. DESKTOP FOLDERS & ALBUMS VIEW */}
        {!isLoading && viewMode === 'folder' && (
          <div className="space-y-5 animate-in fade-in duration-200">
            {/* Case A: Root Desktop Folders Grid */}
            {!activeFolderCategory ? (
              <div className="space-y-4">
                {/* Header Information Bar */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-purple-50 text-[#653ef1] flex items-center justify-center font-bold shadow-2xs border border-purple-100 shrink-0">
                      <Folder className="w-5 h-5 fill-[#653ef1]/20" />
                    </div>
                    <div>
                      <h2 className="text-sm font-bold text-slate-900 tracking-tight flex items-center gap-2">
                        <span>Desktop Folders & Categories</span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#653ef1]/10 text-[#653ef1] border border-[#653ef1]/20">
                          {categoryFolderList.length} Folders
                        </span>
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Double-click or select any desktop folder below to open and browse photos, blueprints, and files.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 self-end sm:self-auto">
                    <span className="bg-slate-100 px-2.5 py-1 rounded-lg">
                      {currentList.length} Total Files
                    </span>
                    <span className="bg-purple-50 text-[#653ef1] px-2.5 py-1 rounded-lg border border-purple-100 font-mono">
                      {formatFileSize(totalStorageBytes)}
                    </span>
                  </div>
                </div>

                {/* Empty Folders check (e.g. if search query matched 0 folders) */}
                {categoryFolderList.length === 0 ? (
                  <div className="p-12 text-center bg-white rounded-2xl border border-slate-200 space-y-3 shadow-2xs">
                    <Folder className="w-10 h-10 text-slate-300 mx-auto" />
                    <h3 className="text-sm font-bold text-slate-700">No Folders Match Search</h3>
                    <p className="text-xs text-slate-500 max-w-sm mx-auto">
                      No document folders or files match "{searchQuery}". Clear your search or reset filters.
                    </p>
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="px-3.5 py-1.5 rounded-xl bg-[#653ef1] text-white text-xs font-bold shadow-xs cursor-pointer"
                    >
                      Clear Search
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-4 2xl:grid-cols-5 gap-4">
                    {categoryFolderList.map((folder) => {
                      const meta = getCategoryFolderMeta(folder.value);
                      const IconComponent = meta.icon;

                      return (
                        <div
                          key={folder.value}
                          onClick={() => {
                            setActiveFolderCategory(folder.value);
                            setFolderSearchQuery('');
                            setFolderFileType('all');
                          }}
                          className="bg-white rounded-2xl border border-slate-200/90 hover:border-[#653ef1]/50 p-5 shadow-2xs hover:shadow-xl hover:-translate-y-1.5 transition-all duration-300 group cursor-pointer relative overflow-hidden flex flex-col justify-between"
                        >
                          {/* Folder Top Glow on hover */}
                          <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-transparent via-[#653ef1]/60 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />

                          {/* Desktop Folder Icon Art with 3D Depth & Paper/Photo Peek */}
                          <div className="relative w-28 h-20 mb-4 mx-auto flex items-center justify-center">
                            {/* Realistic Folder Tab */}
                            <div className="absolute top-0 left-2 w-11 h-4 bg-gradient-to-r from-[#653ef1] to-[#7f5af8] rounded-t-lg shadow-2xs" />

                            {/* Back Folder Body */}
                            <div className="absolute top-2.5 inset-x-0 bottom-0 bg-gradient-to-br from-[#653ef1] via-[#5b32e6] to-[#4c24d4] rounded-2xl shadow-sm" />

                            {/* Paper / Image Sheets Peeking Out */}
                            <div className="absolute top-3.5 inset-x-2.5 h-10 bg-white rounded-t-md shadow-xs border border-white/90 transition-all duration-300 group-hover:-translate-y-3 flex items-center justify-center overflow-hidden">
                              {folder.imageThumbnails.length > 0 ? (
                                <img
                                  src={folder.imageThumbnails[0]}
                                  alt=""
                                  className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-300"
                                  onError={(e) => {
                                    const img = e.currentTarget;
                                    if (!img.dataset.retried) {
                                      img.dataset.retried = '1';
                                      const sep = img.src.includes('?') ? '&' : '?';
                                      img.src = `${img.src}${sep}retry=${Date.now()}`;
                                      return;
                                    }
                                    img.style.display = 'none';
                                  }}
                                />
                              ) : (
                                <div className="w-full h-full p-1.5 flex flex-col justify-center gap-1 bg-gradient-to-b from-slate-50 to-slate-100">
                                  <div className="w-10 h-1 bg-slate-300 rounded-full" />
                                  <div className="w-14 h-1 bg-slate-200 rounded-full" />
                                  <div className="w-8 h-1 bg-[#653ef1]/30 rounded-full" />
                                </div>
                              )}
                            </div>

                            {/* Second Peeking Image thumbnail if multiple images */}
                            {folder.imageThumbnails.length > 1 && (
                              <div className="absolute top-2 inset-x-3.5 h-8 bg-white/90 rounded-t-sm shadow-xs border border-white/80 transition-all duration-300 group-hover:-translate-y-4.5 -rotate-3 overflow-hidden opacity-90 group-hover:opacity-100">
                                <img
                                  src={folder.imageThumbnails[1]}
                                  alt=""
                                  className="w-full h-full object-cover"
                                  onError={(e) => {
                                    const img = e.currentTarget;
                                    if (!img.dataset.retried) {
                                      img.dataset.retried = '1';
                                      const sep = img.src.includes('?') ? '&' : '?';
                                      img.src = `${img.src}${sep}retry=${Date.now()}`;
                                      return;
                                    }
                                    img.style.display = 'none';
                                  }}
                                />
                              </div>
                            )}

                            {/* Front Folder Flap with 3D Depth & Glossy Bevel */}
                            <div className="absolute top-7 inset-x-0 bottom-0 bg-gradient-to-b from-[#7e58f8] via-[#653ef1] to-[#552ee6] rounded-b-2xl rounded-t-md shadow-md transition-all duration-300 group-hover:scale-y-[0.96] flex items-center justify-center border-t border-white/30">
                              {/* Center category icon badge in frosted glass */}
                              <div className="w-7 h-7 rounded-lg bg-white/20 backdrop-blur-xs flex items-center justify-center text-white shadow-2xs border border-white/20">
                                <IconComponent className="w-4 h-4 stroke-[2.2]" />
                              </div>
                            </div>

                            {/* File count pill badge */}
                            <span
                              className={`absolute -top-1 -right-1 text-[10px] font-bold px-2 py-0.5 rounded-full border shadow-2xs tabular-nums ${
                                folder.fileCount > 0
                                  ? 'bg-[#653ef1] text-white border-white ring-2 ring-purple-100'
                                  : 'bg-slate-100 text-slate-500 border-slate-200'
                              }`}
                            >
                              {folder.fileCount}
                            </span>
                          </div>

                          {/* Folder Info */}
                          <div className="text-center space-y-1 mt-1">
                            <h3
                              className="text-sm font-bold text-slate-900 group-hover:text-[#653ef1] transition-colors line-clamp-1"
                              title={folder.label}
                            >
                              {folder.label}
                            </h3>

                            <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-500 font-medium">
                              <span>{folder.fileCount} {folder.fileCount === 1 ? 'file' : 'files'}</span>
                              <span>•</span>
                              <span className="font-mono text-slate-600">{formatFileSize(folder.totalBytes)}</span>
                            </div>

                            {/* Image previews peek row */}
                            {folder.imageThumbnails.length > 0 && (
                              <div className="flex items-center justify-center gap-1 mt-2 pt-2 border-t border-slate-100">
                                <span className="text-[10px] font-semibold text-slate-400">Photos:</span>
                                <div className="flex -space-x-1.5 overflow-hidden">
                                  {folder.imageThumbnails.slice(0, 3).map((thumb, idx) => (
                                    <img
                                      key={idx}
                                      src={thumb}
                                      alt=""
                                      className="inline-block h-5 w-5 rounded-full ring-2 ring-white object-cover shadow-2xs"
                                      onError={(e) => {
                                        (e.target as HTMLElement).style.display = 'none';
                                      }}
                                    />
                                  ))}
                                </div>
                                {folder.imageCount > 3 && (
                                  <span className="text-[10px] text-slate-500 font-bold">
                                    +{folder.imageCount - 3}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Folder Card Footer */}
                          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] font-semibold text-[#653ef1] group-hover:text-[#5022e3]">
                            <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                              {meta.tag}
                            </span>
                            <span className="flex items-center gap-1 group-hover:translate-x-1 transition-transform">
                              <span>Open Folder</span>
                              <ChevronRight className="w-3.5 h-3.5 stroke-[2.5]" />
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              /* Case B: Inside Active Category Folder */
              <div className="space-y-4">
                {/* Navigation Bar & Breadcrumb */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs">
                  <div className="flex items-center gap-3 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setActiveFolderCategory(null)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:text-[#653ef1] hover:bg-purple-50 hover:border-purple-200 transition-all cursor-pointer shadow-2xs group"
                    >
                      <ArrowLeft className="w-3.5 h-3.5 transition-transform group-hover:-translate-x-0.5" />
                      <span>Back to All Folders</span>
                    </button>

                    <div className="h-4 w-px bg-slate-200 hidden sm:block" />

                    <div className="flex items-center gap-1.5 text-xs text-slate-500">
                      <span className="cursor-pointer hover:text-slate-800" onClick={() => setActiveFolderCategory(null)}>
                        Vault
                      </span>
                      <ChevronRight className="w-3 h-3 text-slate-400" />
                      <span className="font-bold text-slate-900 flex items-center gap-1.5">
                        <FolderOpen className="w-4 h-4 text-[#653ef1]" />
                        <span>{activeFolderData?.label}</span>
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsUploadModalOpen(true)}
                      className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-[#6e46f2] via-[#653ef1] to-[#592be8] hover:from-[#764ff5] hover:to-[#5022e3] transition-all shadow-sm shadow-[#653ef1]/25 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 stroke-[2.2]" />
                      <span>Upload to this Folder</span>
                    </button>
                  </div>
                </div>

                {/* Folder Header Banner */}
                <div className="bg-gradient-to-r from-[#653ef1]/10 via-[#653ef1]/5 to-white border border-[#653ef1]/20 rounded-2xl p-5 shadow-2xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-[#6e46f2] via-[#653ef1] to-[#592be8] text-white flex items-center justify-center font-bold shadow-md shadow-[#653ef1]/25 shrink-0">
                      <FolderOpen className="w-6 h-6" />
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-slate-900 tracking-tight">
                        {activeFolderData?.label}
                      </h2>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Browse, preview full-resolution images, download blueprints, and manage files stored in this category.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-3 py-1 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 shadow-2xs tabular-nums">
                      {activeFolderFilteredFiles.length} {activeFolderFilteredFiles.length === 1 ? 'document' : 'documents'}
                    </span>
                    <span className="px-3 py-1 rounded-xl bg-white border border-slate-200 text-xs font-mono font-bold text-[#653ef1] shadow-2xs tabular-nums">
                      {formatFileSize(activeFolderData?.totalBytes || 0)}
                    </span>
                  </div>
                </div>

                {/* In-Folder Filter Bar */}
                <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={folderSearchQuery}
                      onChange={(e) => setFolderSearchQuery(e.target.value)}
                      placeholder={`Search in ${activeFolderData?.label}...`}
                      className="w-full text-xs pl-9 pr-4 py-1.5 rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#653ef1]/20 focus:border-[#653ef1] transition-all placeholder:text-slate-400"
                    />
                  </div>

                  {/* File Type Filter Pills */}
                  <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0">
                    {(['all', 'image', 'dwg', 'pdf', 'spreadsheet'] as const).map((type) => {
                      const count = type === 'all'
                        ? activeFolderData?.fileCount || 0
                        : type === 'image'
                        ? activeFolderData?.imageCount || 0
                        : type === 'dwg'
                        ? activeFolderData?.dwgCount || 0
                        : type === 'pdf'
                        ? activeFolderData?.pdfCount || 0
                        : activeFolderData?.spreadsheetCount || 0;

                      return (
                        <button
                          key={type}
                          type="button"
                          onClick={() => setFolderFileType(type)}
                          className={`text-xs px-2.5 py-1 rounded-lg font-semibold transition-all shrink-0 cursor-pointer flex items-center gap-1 ${
                            folderFileType === type
                              ? 'bg-[#653ef1] text-white shadow-xs font-bold'
                              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                          }`}
                        >
                          <span>{type === 'all' ? 'All Files' : type.toUpperCase()}</span>
                          <span className={`text-[10px] rounded-full px-1.5 py-0.2 ${
                            folderFileType === type ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-600'
                          }`}>
                            {count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Files & Photos Display inside Open Folder */}
                {activeFolderFilteredFiles.length === 0 ? (
                  <div className="p-12 text-center bg-white rounded-2xl border border-slate-200 space-y-3 shadow-2xs">
                    <div className="w-12 h-12 rounded-2xl bg-purple-50 text-[#653ef1] flex items-center justify-center mx-auto">
                      <FolderOpen className="w-6 h-6" />
                    </div>
                    <h3 className="text-sm font-bold text-slate-800">No Documents in this Folder</h3>
                    <p className="text-xs text-slate-500 max-w-sm mx-auto">
                      {folderSearchQuery.trim()
                        ? `No files match "${folderSearchQuery}" in this folder.`
                        : `This category folder currently has no files uploaded. Click below to add the first document or photo.`}
                    </p>
                    <button
                      type="button"
                      onClick={() => setIsUploadModalOpen(true)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-[#6e46f2] via-[#653ef1] to-[#592be8] hover:from-[#764ff5] hover:to-[#5022e3] transition-all shadow-sm shadow-[#653ef1]/25 cursor-pointer mt-1"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload to {activeFolderData?.label}</span>
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-4 2xl:grid-cols-5 gap-4">
                    {activeFolderFilteredFiles.map((file) => {
                      const isImage = file.file_type === 'image' && Boolean(file.file_url);

                      return (
                        <div
                          key={file.id}
                          className="bg-white rounded-2xl border border-slate-200/90 hover:border-[#653ef1]/40 shadow-2xs hover:shadow-lg transition-all duration-200 flex flex-col justify-between overflow-hidden group relative"
                        >
                          {/* Image or File Thumbnail Header */}
                          {isImage ? (
                            <div
                              onClick={() => {
                                setPreviewFile(file);
                                setIsPreviewOpen(true);
                              }}
                              className="w-full aspect-[4/3] bg-slate-100 relative overflow-hidden cursor-pointer group/thumb"
                            >
                              {file.file_url && !file.file_url.startsWith('blob:') ? (
                                <img
                                  src={resolveFileUrl(file.file_url)}
                                  alt={file.title}
                                  className="w-full h-full object-cover group-hover/thumb:scale-105 transition-transform duration-300"
                                  onError={(e) => {
                                    const img = e.currentTarget;
                                    if (!img.dataset.retried) {
                                      img.dataset.retried = '1';
                                      const sep = img.src.includes('?') ? '&' : '?';
                                      img.src = `${img.src}${sep}retry=${Date.now()}`;
                                      return;
                                    }
                                    img.style.display = 'none';
                                  }}
                                />
                              ) : (
                                <div className="w-full h-full flex flex-col items-center justify-center bg-slate-100 text-slate-400">
                                  <ImageIcon className="w-10 h-10 text-purple-400 mb-1" />
                                  <span className="text-xs font-semibold text-slate-600">Site Inspection Photo</span>
                                </div>
                              )}

                              {/* Gradient vignette overlay */}
                              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/70 via-transparent to-black/20 opacity-60 group-hover/thumb:opacity-80 transition-opacity" />

                              {/* Top Pills */}
                              <div className="absolute top-2.5 inset-x-2.5 flex items-center justify-between pointer-events-none gap-1">
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-black/60 text-white backdrop-blur-xs border border-white/20 truncate max-w-[130px]">
                                  <Building2 className="w-2.5 h-2.5 text-purple-300 shrink-0" />
                                  <span className="truncate">{file.project?.name || project.name || 'Site'}</span>
                                </span>
                                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md bg-black/50 text-white backdrop-blur-xs border border-white/20 shrink-0">
                                  {file.document_no}
                                </span>
                              </div>

                              {/* Hover Quick Action Buttons */}
                              <div className="absolute inset-0 flex items-center justify-center gap-2 opacity-0 group-hover/thumb:opacity-100 transition-opacity bg-black/30 backdrop-blur-2xs">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setPreviewFile(file);
                                    setIsPreviewOpen(true);
                                  }}
                                  className="w-9 h-9 rounded-xl bg-white text-[#653ef1] flex items-center justify-center shadow-lg hover:scale-110 active:scale-95 transition-all cursor-pointer"
                                  title="Fullscreen Preview"
                                >
                                  <Eye className="w-4 h-4 stroke-[2.2]" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDownloadFile(file);
                                  }}
                                  className="w-9 h-9 rounded-xl bg-white text-slate-700 flex items-center justify-center shadow-lg hover:scale-110 active:scale-95 transition-all cursor-pointer"
                                  title="Download"
                                >
                                  <Download className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleToggleStar(file.id, !file.is_starred);
                                  }}
                                  className={`w-9 h-9 rounded-xl bg-white flex items-center justify-center shadow-lg hover:scale-110 active:scale-95 transition-all cursor-pointer ${
                                    file.is_starred ? 'text-amber-500' : 'text-slate-400'
                                  }`}
                                  title="Favorite"
                                >
                                  <Star className={`w-4 h-4 ${file.is_starred ? 'fill-amber-400' : ''}`} />
                                </button>
                              </div>

                              {/* Bottom caption on image */}
                              <div className="absolute bottom-2 inset-x-2.5 text-white pointer-events-none">
                                <span className="text-xs font-bold block truncate drop-shadow-sm">
                                  {file.title}
                                </span>
                              </div>
                            </div>
                          ) : (
                            /* Non-image File Header */
                            <div className="p-4 pb-2">
                              <div className="flex items-start justify-between gap-2 mb-2.5">
                                <div className="w-11 h-11 shrink-0 flex items-center justify-center group-hover:scale-110 transition-transform duration-200">
                                  {getFileIcon(file.file_type)}
                                </div>
                                <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#653ef1]/10 text-[#653ef1] border border-[#653ef1]/20 truncate">
                                  {file.document_no}
                                </span>
                              </div>

                              <h4
                                onClick={() => {
                                  setPreviewFile(file);
                                  setIsPreviewOpen(true);
                                }}
                                className="text-xs font-bold text-slate-900 group-hover:text-[#653ef1] transition-colors cursor-pointer line-clamp-2 leading-snug"
                                title={file.title}
                              >
                                {file.title}
                              </h4>
                              <span className="text-[11px] text-slate-400 font-mono block truncate mt-0.5">
                                {file.file_name}
                              </span>
                            </div>
                          )}

                          {/* Card Metadata & Actions Footer */}
                          <div className="p-3.5 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between text-xs">
                            <div className="flex items-center gap-1.5 font-mono text-[11px] text-slate-500">
                              <span>{formatFileSize(file.file_size)}</span>
                              {file.building_floor && (
                                <>
                                  <span>•</span>
                                  <span className="truncate max-w-[90px]">{file.building_floor}</span>
                                </>
                              )}
                            </div>

                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setPreviewFile(file);
                                  setIsPreviewOpen(true);
                                }}
                                className="p-1.5 text-slate-500 hover:text-[#653ef1] hover:bg-purple-50 rounded-lg transition-colors cursor-pointer"
                                title="View In-App"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadFile(file)}
                                className="p-1.5 text-slate-500 hover:text-[#653ef1] hover:bg-purple-50 rounded-lg transition-colors cursor-pointer"
                                title="Download"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>
                              {activeTab === 'vault' ? (
                                <button
                                  type="button"
                                  onClick={() => handleInitiateDelete(file)}
                                  className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                  title="Move to Recycle Bin"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleRestoreFile(file)}
                                  className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer"
                                  title="Restore"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

      </div>

      {/* Upload Document Modal */}
      <UploadDocumentModal
        isOpen={isUploadModalOpen}
        onClose={() => setIsUploadModalOpen(false)}
        projectId={projectFilter === 'all' ? projectId : projectFilter}
        projectCode={project.code}
        projectName={project.name}
        userEmail={userEmail}
        defaultCategory={(activeFolderCategory as FileCategory) || undefined}
        onFileUploaded={(newFile) => {
          setActiveFiles(prev => [newFile, ...prev]);
          fetchDropdownCategory('document_category', DEFAULT_DOCUMENT_CATEGORIES).then(setDynamicCategories);
        }}
        onCategoryCreated={(cats) => {
          setDynamicCategories(cats);
        }}
        onSiteCreated={async (newProj) => {
          const projs = await fetchAvailableProjects();
          setAvailableProjects(projs);
          setProjectFilter(newProj.id);
        }}
      />

      {/* File Preview Modal (Direct In-App Viewer & Sub-Documents) */}
      <FilePreviewModal
        file={previewFile}
        isOpen={isPreviewOpen}
        onClose={() => {
          setIsPreviewOpen(false);
          setPreviewFile(null);
          setPreviewInitialTab('viewer');
        }}
        initialTab={previewInitialTab}
        currentUserEmail={userEmail}
        onSubDocsCountChange={loadSubDocsCounts}
        onToggleStar={handleToggleStar}
        onFileReplaced={(updated) => {
          setActiveFiles((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
          setPreviewFile(updated);
          setToastMessage({
            text: `Re-uploaded "${updated.file_name}" to cloud storage!`,
            type: 'success',
          });
        }}
        onDeleteFile={(f) => {
          setIsPreviewOpen(false);
          handleInitiateDelete(f);
        }}
        onRestoreFile={(f) => {
          handleRestoreFile(f);
          setIsPreviewOpen(false);
        }}
      />

      {/* Document Multi-User Approvals Modal */}
      {approvalModalFile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 animate-in fade-in"
          onClick={() => !isSavingApproval && setApprovalModalFile(null)}
        >
          <div
            className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 bg-slate-50/80 flex items-center justify-between">
              <div className="min-w-0 pr-2">
                <h3 className="text-sm font-bold text-slate-900 truncate">
                  Document Approvals
                </h3>
                <p className="text-[11px] text-slate-500 truncate mt-0.5">
                  {approvalModalFile.title} ({approvalModalFile.file_name})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setApprovalModalFile(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/50 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              {/* Current User's Action */}
              {(() => {
                const list = Array.isArray(approvalModalFile.approvals) ? approvalModalFile.approvals : [];
                const myMark = list.find(
                  (a) =>
                    (currentUserId && a.user_id === currentUserId) ||
                    (currentUserEmailResolved &&
                      a.user_email?.toLowerCase() === currentUserEmailResolved.toLowerCase())
                );

                return (
                  <>
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                          Your Decision ({currentUserDisplayName})
                        </span>
                        {myMark && (
                          <button
                            type="button"
                            disabled={isSavingApproval}
                            onClick={() => handleSaveDocumentApproval(approvalModalFile, null)}
                            className="text-[10px] font-semibold text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            Clear my mark
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <button
                          type="button"
                          disabled={isSavingApproval}
                          onClick={() => handleSaveDocumentApproval(approvalModalFile, 'approved')}
                          className={`py-2 px-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                            myMark?.decision === 'approved'
                              ? 'bg-[#16a34a] text-white border-[#16a34a] shadow-xs'
                              : 'bg-emerald-50/70 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>Approved</span>
                        </button>

                        <button
                          type="button"
                          disabled={isSavingApproval}
                          onClick={() => handleSaveDocumentApproval(approvalModalFile, 'rejected')}
                          className={`py-2 px-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                            myMark?.decision === 'rejected'
                              ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                              : 'bg-rose-50/70 text-rose-700 border-rose-200 hover:bg-rose-100'
                          }`}
                        >
                          <X className="w-3.5 h-3.5 shrink-0" />
                          <span>Rejected</span>
                        </button>

                        <button
                          type="button"
                          disabled={isSavingApproval}
                          onClick={() => handleSaveDocumentApproval(approvalModalFile, 'not_required')}
                          className={`py-2 px-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                            myMark?.decision === 'not_required'
                              ? 'bg-[#653ef1] text-white border-[#653ef1] shadow-xs'
                              : 'bg-indigo-50/70 text-indigo-700 border-indigo-200 hover:bg-indigo-100'
                          }`}
                        >
                          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                          <span>Not Req.</span>
                        </button>
                      </div>
                    </div>

                    {/* All Users' Marks */}
                    <div className="pt-3 border-t border-slate-100 space-y-2">
                      <div className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                        Team Review History ({list.length})
                      </div>

                      {list.length === 0 ? (
                        <div className="py-5 text-center rounded-xl bg-slate-50 border border-slate-100 text-slate-400 text-xs">
                          No team members have marked this document yet.
                        </div>
                      ) : (
                        <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
                          {list.map((item, i) => (
                            <div
                              key={`${item.user_id}-${i}`}
                              className="p-2.5 rounded-xl border border-slate-200/80 bg-slate-50/60 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="font-bold text-slate-800 truncate flex items-center gap-1.5">
                                  <User className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                                  <span className="truncate">{item.user_name}</span>
                                </div>
                                <div className="text-[10px] text-slate-400 mt-0.5 truncate">
                                  {item.user_email ? `${item.user_email} • ` : ''}
                                  {formatMumbaiDate(item.updated_at)}
                                </div>
                              </div>
                              <span
                                className={`shrink-0 px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                                  item.decision === 'approved'
                                    ? 'bg-[#e6f9ed] text-[#16a34a] border-[#b8f0ca]'
                                    : item.decision === 'rejected'
                                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                                    : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                }`}
                              >
                                {item.decision === 'approved'
                                  ? 'Approved'
                                  : item.decision === 'rejected'
                                  ? 'Rejected'
                                  : 'Approval Not Required'}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Safe Delete Confirmation Modal (Requires typing "DELETE") */}
      {fileToDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 animate-in fade-in duration-150"
          onClick={() => {
            if (!isDeletingFile) {
              setFileToDelete(null);
              setDeleteConfirmText('');
            }
          }}
        >
          <div
            className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-rose-50 border-b border-rose-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-100 border border-rose-200 flex items-center justify-center text-rose-700">
                  <AlertTriangle className="w-5 h-5 stroke-[2.2]" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-rose-950">Confirm Document Delete</h3>
                  <p className="text-[11px] text-rose-700">Moves document to Recycle Bin</p>
                </div>
              </div>
              <button
                type="button"
                disabled={isDeletingFile}
                onClick={() => {
                  setFileToDelete(null);
                  setDeleteConfirmText('');
                }}
                className="p-1.5 rounded-lg text-rose-400 hover:text-rose-700 hover:bg-rose-100/70 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <p className="text-slate-600 leading-relaxed">
                Are you sure you want to delete{' '}
                <span className="font-bold text-slate-900">&ldquo;{fileToDelete.title}&rdquo;</span>?
                You can restore it anytime from the Recycle Bin.
              </p>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
                  Type <span className="font-mono text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded border border-rose-200">DELETE</span> to confirm
                </label>
                <input
                  type="text"
                  autoFocus
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder="Type DELETE"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && deleteConfirmText.trim().toUpperCase() === 'DELETE') {
                      e.preventDefault();
                      handleConfirmDeleteFile();
                    }
                  }}
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-xs font-mono font-bold text-slate-900 focus:outline-hidden focus:border-rose-500 focus:ring-1 focus:ring-rose-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={isDeletingFile}
                  onClick={() => {
                    setFileToDelete(null);
                    setDeleteConfirmText('');
                  }}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deleteConfirmText.trim().toUpperCase() !== 'DELETE' || isDeletingFile}
                  onClick={handleConfirmDeleteFile}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{isDeletingFile ? 'Deleting...' : 'Move to Recycle Bin'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Document Date Modal */}
      {editingDateFile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 animate-in fade-in duration-150"
          onClick={() => !isSavingDate && setEditingDateFile(null)}
        >
          <div
            className="w-full max-w-sm bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 bg-slate-50/80 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2 min-w-0">
                <Calendar className="w-4 h-4 text-[#653ef1] shrink-0" />
                <h3 className="text-sm font-bold text-slate-900 truncate">Edit Document Date</h3>
              </div>
              <button
                type="button"
                disabled={isSavingDate}
                onClick={() => setEditingDateFile(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/50 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditedDate} className="p-5 space-y-4 text-xs">
              <p className="text-slate-600 truncate">
                Document: <span className="font-bold text-slate-900">{editingDateFile.title}</span>
              </p>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Document / Upload Date <span className="text-rose-500">*</span>
                </label>
                <input
                  type="date"
                  required
                  autoFocus
                  value={editingDateValue}
                  onChange={(e) => setEditingDateValue(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-900 focus:outline-hidden focus:border-[#653ef1] focus:ring-1 focus:ring-[#653ef1]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={isSavingDate}
                  onClick={() => setEditingDateFile(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingDate || !editingDateValue}
                  className="px-4 py-2 rounded-xl bg-[#653ef1] hover:bg-[#5530d9] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                >
                  {isSavingDate ? 'Saving...' : 'Save Date'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
};
