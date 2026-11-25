import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Link } from 'react-router-dom';
import type { Ticket, CreateTicketData, UpdateTicketData, TicketType } from '@/types/ticket';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CustomSelect } from '@/components/ui/custom-select';
import { ConsultantSelect } from '@/components/ui/consultant-select';
import { fetchConsultants } from '@/redux/slices/consultantSlice';
import { useTicketSettings } from '@/redux/hooks/useTicketSettings';
import { allowedNext, hasRequiredForm, statusLabel } from '@/lib/ticketStatusFlow';
import { TICKET_TYPE_LABELS, ticketTypeOf } from '@/lib/ticketTypes';
import { MultiSelect } from '@/components/ui/multi-select';
import { useAppDispatch, useAppSelector } from '@/redux/hooks/hooks';
import { fetchCustomers } from '@/redux/slices/customerSlice';
import { fetchCategories } from '@/redux/slices/categorySlice';
import { fetchEnvironments } from '@/redux/slices/environmentSlice';
import { fetchCustomizedSolutions } from '@/redux/slices/customizedSolutionSlice';
import { fetchDepartments } from '@/redux/slices/departmentSlice';
import { fetchServiceTypes } from '@/redux/slices/serviceTypeSlice';
import { fetchModules } from '@/redux/slices/moduleSlice';
import { fetchSources } from '@/redux/slices/sourceSlice';
import { UserPlus, Upload, X, File, Image as ImageIcon, Mail, Plus, Sparkles, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { DURATION_REQUIRED_MESSAGE, needsDuration } from '@/lib/ticketDuration';
import { validateFile, formatFileSize } from '@/api/attachmentApi';
import { fetchAutoFillSuggestions, clearAutoFillSuggestions, acceptAutoFillField } from '@/redux/slices/aiSlice';
import { suggestDescription as suggestDescriptionApi } from '@/api/aiApi';
import { getWeekNumber } from '@/utils/weekUtils';

interface Props {
  initialData?: Ticket;
  onSubmit: (data: CreateTicketData | UpdateTicketData, attachments?: File[]) => void;
  isEdit?: boolean;
  /** Create mode: the type to pre-select (from `?type=` — the list the user came from). */
  defaultType?: TicketType;
}

// Employees who can no longer ask for work are left out of "Requested By"
const GONE_STATUSES = ['resigned', 'terminated'];

// Generate week options for the current year (Saturday–Friday, Egypt calendar)
const generateWeekOptions = () => {
  const year = new Date().getFullYear();
  const options: { value: string; label: string }[] = [
    { value: '', label: '-- Select Week --' },
  ];
  const d = new Date(year, 0, 1);
  // Advance to first Saturday (getDay() === 6)
  while (d.getDay() !== 6) d.setDate(d.getDate() + 1);
  let week = 1;
  while (d.getFullYear() === year && week <= 53) {
    const start = new Date(d);
    const end = new Date(d);
    end.setDate(end.getDate() + 6); // Saturday + 6 = Friday
    const fmt = (dt: Date) => dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    options.push({ value: String(week), label: `Week ${week} — ${fmt(start)} to ${fmt(end)}` });
    d.setDate(d.getDate() + 7);
    week++;
  }
  return options;
};
const WEEK_OPTIONS = generateWeekOptions();

// Scheduled week is derived from the dates: the start date when set, otherwise
// the internal delivery date. Returns undefined when neither is available.
const autoWeek = (startDate?: string, internalDeliveryDate?: string): number | undefined =>
  getWeekNumber(startDate || internalDeliveryDate, 53) ?? undefined;

// Generate a unique ticket number
const generateTicketNumber = () => {
  const prefix = 'TKT';
  const timestamp = Date.now();
  const random = Math.floor(Math.random() * 1000).toString().padStart(3, '0');
  return `${prefix}-${timestamp}-${random}`;
};

export default function TicketForm({ initialData, onSubmit, isEdit = false, defaultType = 'customer' }: Props) {
  const dispatch = useAppDispatch();
  const { categories, loading: categoriesLoading } = useAppSelector((state) => state.categories);
  const { customers, loading: customersLoading } = useAppSelector((state) => state.customers);
  const { environments } = useAppSelector((state) => state.environments);
  const { customizedSolutions } = useAppSelector((state) => state.customizedSolutions);
  const { departments } = useAppSelector((state) => state.departments);
  const { serviceTypes } = useAppSelector((state) => state.serviceTypes);
  const { modules } = useAppSelector((state) => state.modules);
  const { sources } = useAppSelector((state) => state.sources);
  const { user, userType, consultantRole } = useAppSelector((state) => state.auth);

  // Get customer ID - if consultant, leave empty for selection; if customer, use their ID
  const isConsultant = userType === 'employee';
  const isAdmin = isConsultant && consultantRole === 'admin';
  const customerId = isConsultant ? '' : (user?._id || '');

  // Ticket type (staff only — customers always raise Customer tickets) and, for
  // Internal / R&D, the employee asking for the work (defaults to me).
  const { canSeeRnd, ready: settingsReady, statusFlow, bypassStatusOrder } = useTicketSettings();
  const { consultants, loading: consultantsLoading } = useAppSelector((state) => state.consultants);
  const [ticketType, setTicketType] = useState<TicketType>(isConsultant ? defaultType : 'customer');
  const [requestedBy, setRequestedBy] = useState<string>(isConsultant && !isEdit ? user?._id ?? '' : '');
  const isCustomerType = !isConsultant || ticketType === 'customer';
  // On edit, the customer the ticket already had (only admins may change it)
  const initialCustomerId =
    initialData?.customer && typeof initialData.customer === 'object'
      ? initialData.customer._id
      : initialData?.customer ?? '';

  // R&D asked for (e.g. ?type=rnd) but the user may not see R&D → Customer
  useEffect(() => {
    if (!isEdit && settingsReady && !canSeeRnd && ticketType === 'rnd') setTicketType('customer');
  }, [isEdit, settingsReady, canSeeRnd, ticketType]);

  const ticketTypeOptions = useMemo(
    () =>
      (['customer', 'internal', 'rnd'] as TicketType[])
        .filter((t) => t !== 'rnd' || canSeeRnd || ticketType === 'rnd')
        .map((t) => ({ value: t, label: TICKET_TYPE_LABELS[t] })),
    [canSeeRnd, ticketType]
  );

  const requesterChoices = useMemo(
    () => consultants.filter((c) => !GONE_STATUSES.includes(c.status) || c._id === requestedBy),
    [consultants, requestedBy]
  );

  const [formData, setFormData] = useState<CreateTicketData | UpdateTicketData>(
    isEdit
      ? {
          subject: '',
          description: '',
          category: '',
          priority: 'medium',
          status: 'new',
          startDate: '',
          deliveryEstimationDate: '',
          environment: '',
          feature: '',
          department: '',
          serviceType: '',
          scope: [],
          source: '',
          internalDeliveryDate: '',
          scheduledWeek: undefined,
          durationHours: undefined,
          resolvedAt: '',
          closedAt: '',
          deliveredAt: '',
        }
      : {
          ticketNumber: generateTicketNumber(),
          customer: customerId,
          subject: '',
          description: '',
          category: '',
          priority: 'medium',
          startDate: '',
          deliveryEstimationDate: '',
          environment: '',
          feature: '',
          department: '',
          serviceType: '',
          scope: [],
          source: '',
          internalDeliveryDate: '',
          scheduledWeek: undefined,
          durationHours: undefined,
          resolvedAt: '',
          closedAt: '',
          deliveredAt: '',
        }
  );

  const [attachments, setAttachments] = useState<File[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [notifyEmails, setNotifyEmails] = useState<string[]>([]);
  const [notifyEmailInput, setNotifyEmailInput] = useState('');
  const [notifyEmailError, setNotifyEmailError] = useState<string | null>(null);

  // AI description suggestion (generated from the subject; editable before accepting)
  const [aiSuggesting, setAiSuggesting] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState<string | null>(null);

  const { autoFill } = useAppSelector((state) => state.ai);
  const analyzeDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const triggerAnalysis = useCallback((subject: string, description: string) => {
    if (isEdit || description.length < 30) return;
    if (analyzeDebounceRef.current) clearTimeout(analyzeDebounceRef.current);
    analyzeDebounceRef.current = setTimeout(() => {
      dispatch(fetchAutoFillSuggestions({ subject, description }));
    }, 800);
  }, [isEdit, dispatch]);

  useEffect(() => {
    return () => {
      dispatch(clearAutoFillSuggestions());
      if (analyzeDebounceRef.current) clearTimeout(analyzeDebounceRef.current);
    };
  }, [dispatch]);

  // Memoize dropdown options — avoids recreating arrays on every render
  const customerOptions = useMemo(() => [
    { value: '', label: customersLoading ? 'Loading customers...' : 'Select a customer' },
    ...customers.map((c) => ({ value: c._id, label: `${c.companyName} - ${c.email}` })),
  ], [customers, customersLoading]);

  const categoryOptions = useMemo(() => [
    { value: '', label: categoriesLoading ? 'Loading categories...' : 'Select a category' },
    ...categories.map((c) => ({ value: c._id, label: c.name })),
  ], [categories, categoriesLoading]);

  const environmentOptions = useMemo(() => [
    { value: '', label: '-- Select Environment --' },
    ...(environments?.filter(e => e.isActive).map(e => ({ value: e._id, label: e.name })) ?? []),
  ], [environments]);

  const customizedSolutionOptions = useMemo(() => [
    { value: '', label: '-- Select Customized Solution --' },
    ...(customizedSolutions?.filter(f => f.isActive).map(f => ({ value: f._id, label: f.name })) ?? []),
  ], [customizedSolutions]);

  const departmentOptions = useMemo(() => [
    { value: '', label: '-- Select Department --' },
    ...(departments?.filter(d => d.isActive).map(d => ({ value: d._id, label: d.name })) ?? []),
  ], [departments]);

  const serviceTypeOptions = useMemo(() => [
    { value: '', label: '-- Select Service Type --' },
    ...(serviceTypes?.filter(st => st.isActive).map(st => ({ value: st._id, label: st.name })) ?? []),
  ], [serviceTypes]);

  const moduleItems = useMemo(
    () => modules?.filter(m => m.isActive).map(m => ({ _id: m._id, name: m.name })) ?? [],
    [modules]
  );

  const sourceOptions = useMemo(() => [
    { value: '', label: '-- Select Source --' },
    ...(sources?.filter(s => s.isActive).map(s => ({ value: s._id, label: s.name })) ?? []),
  ], [sources]);

  useEffect(() => {
    // Fetch categories
    dispatch(fetchCategories({ limit: 1000 }));
    // Fetch customers if user is a consultant
    if (isConsultant) {
      dispatch(fetchCustomers({ limit: 1000 }));
      // "Requested By" for Internal / R&D tickets
      dispatch(fetchConsultants({ limit: 1000 }));
    }
    // Fetch all reference data for the new properties
    dispatch(fetchEnvironments({ isActive: true, limit: 1000 }));
    dispatch(fetchCustomizedSolutions({ isActive: true, limit: 1000 }));
    dispatch(fetchDepartments({ isActive: true, limit: 1000 }));
    dispatch(fetchServiceTypes({ isActive: true, limit: 1000 }));
    dispatch(fetchModules({ isActive: true, limit: 1000 }));
    dispatch(fetchSources({ isActive: true, limit: 1000 }));
  }, [dispatch, isConsultant]);

  // Update customer ID when user is loaded
  useEffect(() => {
    if (customerId && !isEdit) {
      setFormData((prev) => ({
        ...prev,
        customer: customerId,
      } as CreateTicketData));
    }
  }, [customerId, isEdit]);

  useEffect(() => {
    if (initialData) {
      const categoryId = typeof initialData.category === 'string'
        ? initialData.category
        : initialData.category?._id || '';

      // Helper function to extract ID from string or object
      const extractId = (field: string | { _id: string } | undefined): string => {
        if (!field) return '';
        return typeof field === 'string' ? field : field._id || '';
      };

      // Extract IDs from a scope array (each item may be a string or object)
      const extractScopeIds = (field: typeof initialData.scope): string[] => {
        if (!field) return [];
        if (Array.isArray(field)) {
          return field.map(s => (typeof s === 'string' ? s : s._id)).filter(Boolean);
        }
        return [];
      };

      const toDateInput = (val?: string) => (val ? val.slice(0, 10) : '');

      if (isEdit) {
        setTicketType(ticketTypeOf(initialData));
        setRequestedBy(extractId(initialData.requestedBy ?? undefined));
        setFormData({
          subject: initialData.subject,
          description: initialData.description,
          category: categoryId,
          priority: initialData.priority,
          status: initialData.status,
          customer: extractId(initialData.customer ?? undefined),
          startDate: toDateInput(initialData.startDate),
          deliveryEstimationDate: toDateInput(initialData.deliveryEstimationDate),
          environment: extractId(initialData.environment),
          feature: extractId(initialData.feature),
          department: extractId(initialData.department),
          serviceType: extractId(initialData.serviceType),
          scope: extractScopeIds(initialData.scope),
          source: extractId(initialData.source),
          internalDeliveryDate: toDateInput(initialData.internalDeliveryDate),
          scheduledWeek: initialData.scheduledWeek ?? autoWeek(toDateInput(initialData.startDate), toDateInput(initialData.internalDeliveryDate)),
          durationHours: initialData.durationHours,
          resolvedAt: toDateInput(initialData.resolvedAt),
          closedAt: toDateInput(initialData.closedAt),
          deliveredAt: toDateInput(initialData.deliveredAt),
        });
      } else {
        setFormData({
          ticketNumber: initialData.ticketNumber || generateTicketNumber(),
          customer: customerId,
          subject: initialData.subject,
          description: initialData.description,
          category: categoryId,
          priority: initialData.priority,
          startDate: toDateInput(initialData.startDate),
          deliveryEstimationDate: toDateInput(initialData.deliveryEstimationDate),
          environment: extractId(initialData.environment),
          feature: extractId(initialData.feature),
          department: extractId(initialData.department),
          serviceType: extractId(initialData.serviceType),
          scope: extractScopeIds(initialData.scope),
          source: extractId(initialData.source),
          internalDeliveryDate: toDateInput(initialData.internalDeliveryDate),
          scheduledWeek: initialData.scheduledWeek ?? autoWeek(toDateInput(initialData.startDate), toDateInput(initialData.internalDeliveryDate)),
          durationHours: initialData.durationHours,
          resolvedAt: toDateInput(initialData.resolvedAt),
          closedAt: toDateInput(initialData.closedAt),
          deliveredAt: toDateInput(initialData.deliveredAt),
        });
      }
    }
  }, [initialData, isEdit, customerId]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    const updatedData: any = { ...formData, [name]: value };
    if (name === 'startDate' || name === 'internalDeliveryDate') {
      updatedData.scheduledWeek = autoWeek(updatedData.startDate, updatedData.internalDeliveryDate);
    }
    setFormData(updatedData);
    if (name === 'description') {
      triggerAnalysis(updatedData.subject || '', value);
    }
  };

  const handleSuggestDescription = async () => {
    const subject = (formData.subject || '').trim();
    if (subject.length < 3) {
      toast.error('Write a subject first so AI can suggest a description.');
      return;
    }
    setAiSuggesting(true);
    try {
      const text = await suggestDescriptionApi(subject);
      setAiSuggestion(text);
    } catch {
      toast.error('Could not generate a description. Please try again.');
    } finally {
      setAiSuggesting(false);
    }
  };

  const acceptAiSuggestion = () => {
    if (aiSuggestion == null) return;
    const updated = { ...formData, description: aiSuggestion };
    setFormData(updated);
    triggerAnalysis(updated.subject || '', aiSuggestion);
    setAiSuggestion(null);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setAttachmentError(null);
    const newFiles: File[] = [];
    const errors: string[] = [];

    Array.from(files).forEach((file) => {
      const validation = validateFile(file);
      if (validation.valid) {
        newFiles.push(file);
      } else {
        errors.push(`${file.name}: ${validation.error}`);
      }
    });

    if (errors.length > 0) {
      setAttachmentError(errors.join('; '));
    }

    if (newFiles.length > 0) {
      setAttachments([...attachments, ...newFiles]);
    }

    // Reset input
    e.target.value = '';
  };

  const removeAttachment = (index: number) => {
    setAttachments(attachments.filter((_, i) => i !== index));
  };

  const getFileIcon = (fileType: string) => {
    if (fileType.startsWith('image/')) return <ImageIcon className="h-5 w-5 text-brand-500" />;
    return <File className="h-5 w-5 text-on-surface-variant" />;
  };

  const addNotifyEmail = () => {
    const email = notifyEmailInput.trim().toLowerCase();
    const emailRegex = /^\w+([\.-]?\w+)*@\w+([\.-]?\w+)*(\.\w{2,3})+$/;
    if (!email) return;
    if (!emailRegex.test(email)) {
      setNotifyEmailError('Invalid email address');
      return;
    }
    if (notifyEmails.includes(email)) {
      setNotifyEmailError('Email already added');
      return;
    }
    setNotifyEmails([...notifyEmails, email]);
    setNotifyEmailInput('');
    setNotifyEmailError(null);
  };

  const removeNotifyEmail = (email: string) => {
    setNotifyEmails(notifyEmails.filter((e) => e !== email));
  };

  const handleNotifyEmailKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addNotifyEmail();
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    // Customer: required for Customer tickets only. Customer users fill it from
    // their own account; staff pick it.
    if (!isConsultant && !isEdit && !(formData as CreateTicketData).customer) {
      toast.error('Customer information is missing. Please refresh the page and try again.');
      return;
    }
    if (isConsultant && isCustomerType && !formData.customer) {
      toast.error('Customer is required for Customer tickets.');
      return;
    }
    // Internal / R&D: who asked for it
    if (isConsultant && !isCustomerType && !requestedBy) {
      toast.error('Requested By is required for Internal and R&D tickets.');
      return;
    }

    if (!formData.serviceType) {
      toast.error('Service Type is required.');
      return;
    }
    if (!formData.scope || (formData.scope as string[]).length === 0) {
      toast.error('Module is required. Please select at least one module.');
      return;
    }

    if (isConsultant) {
      const fd = formData as CreateTicketData | UpdateTicketData;
      if (!fd.deliveryEstimationDate) {
        toast.error('Delivery Date is required.');
        return;
      }
      if (!fd.internalDeliveryDate) {
        toast.error('Internal Delivery Date is required.');
        return;
      }
      if (!fd.scheduledWeek) {
        toast.error('Scheduled Week is required.');
        return;
      }
      if (fd.durationHours === undefined || fd.durationHours === null || String(fd.durationHours) === '') {
        toast.error('Actual Duration is required.');
        return;
      }
      // Past Assigned, zero hours is not a duration
      if (isEdit && initialData && needsDuration(initialData.status, fd.durationHours)) {
        toast.error(DURATION_REQUIRED_MESSAGE);
        return;
      }
    }

    // Clean up empty optional fields before submitting. Internal / R&D tickets
    // carry no customer — on edit `customer: null` clears one the ticket had.
    const cleanedData = Object.fromEntries(
      Object.entries(formData).filter(([key, value]) =>
        value !== '' && value !== undefined && !(Array.isArray(value) && value.length === 0) &&
        !(key === 'customer' && !isCustomerType)
      )
    );

    // Staff send the type (customers' tickets are always Customer — the API forces it)
    const typeFields: Pick<CreateTicketData, 'ticketType' | 'requestedBy'> = isConsultant
      ? { ticketType, ...(isCustomerType ? {} : { requestedBy }) }
      : {};

    const finalData = isEdit
      ? { ...cleanedData, ...typeFields, ...(isConsultant && !isCustomerType ? { customer: null } : {}) }
      : { ...cleanedData, ...typeFields, notifyEmails };

    onSubmit(finalData as CreateTicketData | UpdateTicketData, attachments);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-8 form-card">
      {/* BASIC INFORMATION SECTION */}
      <div className="space-y-4">
        <h3 className="form-section-title">Basic Information</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Ticket Type — staff only; R&D only for who may see it */}
          {isConsultant && (
            <div className="md:col-span-2">
              <label className="form-label">Ticket Type *</label>
              <CustomSelect
                value={ticketType}
                onChange={(val) => {
                  const next = val as TicketType;
                  setTicketType(next);
                  // Internal / R&D need a requester — start with me
                  if (next !== 'customer' && !requestedBy && user?._id) setRequestedBy(user._id);
                }}
                placeholder="Ticket type"
                options={ticketTypeOptions}
              />
              <p className="mt-1 text-xs text-on-surface-variant">
                {ticketType === 'customer'
                  ? 'Work for a customer — the customer is notified and can rate it.'
                  : ticketType === 'internal'
                  ? 'Work for our own team — no customer, no customer emails or rating.'
                  : 'Research & development — visible to admins and the R&D department only.'}
              </p>
            </div>
          )}

          {/* Requested By — Internal / R&D tickets */}
          {isConsultant && !isCustomerType && (
            <div className="md:col-span-2">
              <label className="form-label">Requested By *</label>
              <ConsultantSelect
                consultants={requesterChoices}
                loading={consultantsLoading}
                value={requestedBy}
                onChange={setRequestedBy}
                placeholder="Choose the employee asking for this…"
              />
            </div>
          )}

          {/* Customer Selection — staff, Customer tickets only */}
          {isConsultant && isCustomerType && (
            <div className="md:col-span-2">
              <div className="flex items-center justify-between mb-2">
                <label className="form-label">Customer *</label>
                {!isEdit && (
                  <Link
                    to="/customers/create"
                    onClick={() => sessionStorage.setItem('customerCreateReferrer', 'ticket-create')}
                    className="text-sm text-brand-600 hover:text-brand-700 flex items-center gap-1"
                  >
                    <UserPlus className="h-4 w-4" />
                    Add New Customer
                  </Link>
                )}
              </div>
              <CustomSelect
                value={
                  isEdit
                    ? (formData as UpdateTicketData).customer || ''
                    : (formData as CreateTicketData).customer || ''
                }
                onChange={(val) => setFormData({ ...formData, customer: val })}
                placeholder={customersLoading ? 'Loading customers...' : 'Select a customer'}
                disabled={customersLoading || (isEdit && !isAdmin && Boolean(initialCustomerId))}
                options={customerOptions}
              />
              {isEdit && !isAdmin && Boolean(initialCustomerId) && (
                <p className="mt-1 text-xs text-on-surface-variant">Only admins can change the customer on an existing ticket.</p>
              )}
            </div>
          )}

          <div className="md:col-span-2">
            <label className="form-label">Subject *</label>
            <Input
              name="subject"
              value={formData.subject || ''}
              onChange={handleChange}
              placeholder="Brief description of the issue"
              required
            />
          </div>

          <div className="md:col-span-2">
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="form-label mb-0">Description *</label>
              <button
                type="button"
                onClick={handleSuggestDescription}
                disabled={aiSuggesting || (formData.subject || '').trim().length < 3}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-500 hover:opacity-80 disabled:opacity-40 disabled:cursor-not-allowed transition-opacity"
                title="Let AI suggest a description from the subject"
              >
                <Sparkles className={`w-3.5 h-3.5 ${aiSuggesting ? 'animate-pulse' : ''}`} />
                {aiSuggesting ? 'Suggesting…' : 'Suggest with AI'}
              </button>
            </div>
            <textarea
              name="description"
              value={formData.description || ''}
              onChange={handleChange}
              placeholder="Detailed description of the ticket"
              required
              rows={4}
              className="form-select min-h-[120px] h-auto py-2.5"
            />

            {aiSuggestion !== null && (
              <div className="mt-2 rounded-lg border border-brand-500/30 bg-brand-500/5 p-3 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-brand-500">
                  <Sparkles className="w-3.5 h-3.5" />
                  AI suggestion — edit if needed, then accept
                </div>
                <textarea
                  value={aiSuggestion}
                  onChange={(e) => setAiSuggestion(e.target.value)}
                  rows={4}
                  className="form-select min-h-[100px] h-auto py-2.5 w-full text-sm"
                />
                <div className="flex items-center gap-2">
                  <Button type="button" size="sm" onClick={acceptAiSuggestion}>
                    <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                    Accept
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setAiSuggestion(null)}>
                    Dismiss
                  </Button>
                </div>
              </div>
            )}
          </div>

        </div>
      </div>

      {/* CATEGORIZATION SECTION */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="form-section-title">Categorization</h3>
          {!isEdit && (
            <button
              type="button"
              onClick={() => dispatch(fetchAutoFillSuggestions({ subject: formData.subject || '', description: formData.description || '' }))}
              disabled={autoFill.loading || !(formData.description && (formData.description as string).length >= 30)}
              className="flex items-center gap-1.5 text-xs font-medium text-brand-500 hover:text-brand-600 disabled:opacity-40 transition-colors"
            >
              <Sparkles className={`h-3.5 w-3.5 ${autoFill.loading ? 'animate-pulse' : ''}`} />
              {autoFill.loading ? 'Analyzing...' : 'AI Analyze'}
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="form-label">Service Type *</label>
            <CustomSelect
              value={formData.serviceType || ''}
              onChange={(val) => setFormData({ ...formData, serviceType: val })}
              placeholder="-- Select Service Type --"
              options={serviceTypeOptions}
            />
            {autoFill.suggestions?.serviceTypeId && !autoFill.acceptedFields.includes('serviceType') && !autoFill.acceptedFields.includes('serviceType_rejected') && (
              <div className="mt-1.5 flex items-center gap-2 p-2 rounded-[0.5rem] bg-brand-50 border border-brand-200">
                <Sparkles className="h-3 w-3 text-brand-500 shrink-0" />
                <span className="text-xs text-brand-700 flex-1">
                  AI suggests: <strong>{autoFill.suggestions.serviceType}</strong>
                </span>
                <button type="button" onClick={() => { setFormData({ ...formData, serviceType: autoFill.suggestions!.serviceTypeId! }); dispatch(acceptAutoFillField('serviceType')); }} className="p-0.5 text-brand-600 hover:text-brand-800 transition-colors" title="Accept"><CheckCircle2 className="h-3.5 w-3.5" /></button>
                <button type="button" onClick={() => dispatch(acceptAutoFillField('serviceType_rejected'))} className="p-0.5 text-on-surface-variant hover:text-error transition-colors" title="Dismiss"><X className="h-3.5 w-3.5" /></button>
              </div>
            )}
          </div>

          <div>
            <label className="form-label">Category *</label>
            <CustomSelect
              value={formData.category || ''}
              onChange={(val) => setFormData({ ...formData, category: val })}
              placeholder={categoriesLoading ? 'Loading categories...' : 'Select a category'}
              disabled={categoriesLoading}
              options={categoryOptions}
            />
            {autoFill.suggestions?.categoryId && !autoFill.acceptedFields.includes('category') && !autoFill.acceptedFields.includes('category_rejected') && (
              <div className="mt-1.5 flex items-center gap-2 p-2 rounded-[0.5rem] bg-brand-50 border border-brand-200">
                <Sparkles className="h-3 w-3 text-brand-500 shrink-0" />
                <span className="text-xs text-brand-700 flex-1">
                  AI suggests: <strong>{autoFill.suggestions.category}</strong>
                  <span className="ml-1 text-brand-500">({Math.round((autoFill.suggestions.confidence ?? 0) * 100)}%)</span>
                </span>
                <button type="button" onClick={() => { setFormData({ ...formData, category: autoFill.suggestions!.categoryId! }); dispatch(acceptAutoFillField('category')); }} className="p-0.5 text-brand-600 hover:text-brand-800 transition-colors" title="Accept"><CheckCircle2 className="h-3.5 w-3.5" /></button>
                <button type="button" onClick={() => dispatch(acceptAutoFillField('category_rejected'))} className="p-0.5 text-on-surface-variant hover:text-error transition-colors" title="Dismiss"><X className="h-3.5 w-3.5" /></button>
              </div>
            )}
          </div>

          <div>
            <label className="form-label">Module *</label>
            <MultiSelect
              items={moduleItems}
              value={(formData.scope as string[]) ?? []}
              onChange={(val) => setFormData({ ...formData, scope: val })}
              placeholder="-- Select Modules --"
              searchPlaceholder="Search modules..."
            />
          </div>

          <div>
            <label className="form-label">Customized Solution</label>
            <CustomSelect
              value={formData.feature || ''}
              onChange={(val) => setFormData({ ...formData, feature: val })}
              placeholder="-- Select Customized Solution --"
              options={customizedSolutionOptions}
            />
          </div>

          <div>
            <label className="form-label">Priority *</label>
            <CustomSelect
              value={formData.priority || 'medium'}
              onChange={(val) => setFormData({ ...formData, priority: val as 'low' | 'medium' | 'high' | 'critical' })}
              options={[
                { value: 'low', label: 'Low' },
                { value: 'medium', label: 'Medium' },
                { value: 'high', label: 'High' },
                { value: 'critical', label: 'Critical' },
              ]}
            />
            {autoFill.suggestions?.priority && !autoFill.acceptedFields.includes('priority') && !autoFill.acceptedFields.includes('priority_rejected') && (
              <div className="mt-1.5 flex items-center gap-2 p-2 rounded-[0.5rem] bg-brand-50 border border-brand-200">
                <Sparkles className="h-3 w-3 text-brand-500 shrink-0" />
                <span className="text-xs text-brand-700 flex-1">AI suggests: <strong className="capitalize">{autoFill.suggestions.priority}</strong></span>
                <button type="button" onClick={() => { setFormData({ ...formData, priority: autoFill.suggestions!.priority }); dispatch(acceptAutoFillField('priority')); }} className="p-0.5 text-brand-600 hover:text-brand-800 transition-colors" title="Accept"><CheckCircle2 className="h-3.5 w-3.5" /></button>
                <button type="button" onClick={() => dispatch(acceptAutoFillField('priority_rejected'))} className="p-0.5 text-on-surface-variant hover:text-error transition-colors" title="Dismiss"><X className="h-3.5 w-3.5" /></button>
              </div>
            )}
          </div>

          <div>
            <label className="form-label">Priority Number</label>
            <Input
              type="number"
              min={1}
              placeholder="e.g. 1"
              value={formData.priorityNumber ?? ''}
              onChange={(e) => setFormData({
                ...formData,
                priorityNumber: e.target.value === '' ? null : Number(e.target.value),
              })}
            />
          </div>

          {isEdit && (
            <div>
              <label className="form-label">Status *</label>
              <CustomSelect
                value={(formData as UpdateTicketData).status || 'new'}
                onChange={(val) => setFormData({ ...formData, status: val } as UpdateTicketData)}
                options={[
                  { value: 'new', label: 'New' },
                  { value: 'assigned', label: 'Assigned' },
                  { value: 'in_progress', label: 'In Progress' },
                  { value: 'customer_pending', label: 'Customer Pending' },
                  { value: 'resolved', label: 'Resolved' },
                  { value: 'tested', label: 'Tested' },
                  { value: 'closed', label: 'Closed' },
                  { value: 'reopened', label: 'Reopened' },
                  { value: 'delivered', label: 'Delivered' },
                  { value: 'not_related', label: 'Not Related' },
                  { value: 'on_hold', label: 'On Hold' },
                  { value: 'cancelled', label: 'Cancelled' },
                ].filter((o) => {
                  // Status Flow: the saved status plus the statuses it may move to
                  const saved = initialData?.status ?? 'new';
                  return o.value === saved || (allowedNext(statusFlow, saved, bypassStatusOrder) as string[]).includes(o.value);
                })}
              />
              {(() => {
                const chosen = (formData as UpdateTicketData).status;
                return chosen && chosen !== initialData?.status && hasRequiredForm(statusFlow, chosen) ? (
                  <p className="text-xs text-error mt-1">
                    {statusLabel(chosen)} needs the status form — use Change Status on the ticket page.
                  </p>
                ) : null;
              })()}
            </div>
          )}

          <div>
            <label className="form-label">Environment</label>
            <CustomSelect
              value={formData.environment || ''}
              onChange={(val) => setFormData({ ...formData, environment: val })}
              placeholder="-- Select Environment --"
              options={environmentOptions}
            />
          </div>

          <div>
            <label className="form-label">Department</label>
            <CustomSelect
              value={formData.department || ''}
              onChange={(val) => setFormData({ ...formData, department: val })}
              placeholder="-- Select Department --"
              options={departmentOptions}
            />
            {autoFill.suggestions?.departmentId && !autoFill.acceptedFields.includes('department') && !autoFill.acceptedFields.includes('department_rejected') && (
              <div className="mt-1.5 flex items-center gap-2 p-2 rounded-[0.5rem] bg-brand-50 border border-brand-200">
                <Sparkles className="h-3 w-3 text-brand-500 shrink-0" />
                <span className="text-xs text-brand-700 flex-1">AI suggests: <strong>{autoFill.suggestions.department}</strong></span>
                <button type="button" onClick={() => { setFormData({ ...formData, department: autoFill.suggestions!.departmentId! }); dispatch(acceptAutoFillField('department')); }} className="p-0.5 text-brand-600 hover:text-brand-800 transition-colors" title="Accept"><CheckCircle2 className="h-3.5 w-3.5" /></button>
                <button type="button" onClick={() => dispatch(acceptAutoFillField('department_rejected'))} className="p-0.5 text-on-surface-variant hover:text-error transition-colors" title="Dismiss"><X className="h-3.5 w-3.5" /></button>
              </div>
            )}
          </div>

          <div>
            <label className="form-label">Source</label>
            <CustomSelect
              value={formData.source || ''}
              onChange={(val) => setFormData({ ...formData, source: val })}
              placeholder="-- Select Source --"
              options={sourceOptions}
            />
          </div>
        </div>
      </div>

      {/* TIMELINE & PLANNING SECTION - Only for Consultants */}
      {isConsultant && (
        <div className="space-y-4">
          <h3 className="form-section-title">Timeline & Planning</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="form-label">Start Date</label>
              <Input
                type="date"
                name="startDate"
                value={formData.startDate || ''}
                onChange={handleChange}
              />
            </div>

            <div>
              <label className="form-label">{isCustomerType ? 'Customer Delivery Date *' : 'Delivery Date *'}</label>
              <Input
                type="date"
                name="deliveryEstimationDate"
                value={(formData as CreateTicketData | UpdateTicketData).deliveryEstimationDate || ''}
                onChange={handleChange}
              />
            </div>

            <div>
              <label className="form-label">Internal Delivery Date *</label>
              <Input
                type="date"
                name="internalDeliveryDate"
                value={(formData as CreateTicketData | UpdateTicketData).internalDeliveryDate || ''}
                onChange={handleChange}
              />
              <p className="mt-1 text-xs text-on-surface-variant">Internal deadline — not visible to customers.</p>
            </div>

            <div>
              <label className="form-label">Scheduled Week *</label>
              <CustomSelect
                value={String((formData as CreateTicketData | UpdateTicketData).scheduledWeek ?? '')}
                onChange={(val) => setFormData({ ...formData, scheduledWeek: val ? Number(val) : undefined })}
                placeholder="-- Select Week --"
                options={WEEK_OPTIONS}
                disabled
              />
              <p className="mt-1 text-xs text-on-surface-variant">
                Set automatically from the start date (or the internal delivery date when there is no start date).
              </p>
            </div>

            <div>
              <label className="form-label">Actual Duration (hours) *</label>
              <Input
                type="number"
                name="durationHours"
                min={0}
                step={0.5}
                value={(formData as CreateTicketData | UpdateTicketData).durationHours ?? ''}
                onChange={(e) => setFormData({ ...formData, durationHours: e.target.value ? Number(e.target.value) : undefined })}
                placeholder="e.g. 4"
              />
              <p className="mt-1 text-xs text-on-surface-variant">Total hours actually spent working on this ticket.</p>
            </div>

            <div>
              <label className="form-label">Resolved Date</label>
              <Input
                type="date"
                name="resolvedAt"
                value={(formData as any).resolvedAt || ''}
                onChange={handleChange}
              />
            </div>

            <div>
              <label className="form-label">Closed Date</label>
              <Input
                type="date"
                name="closedAt"
                value={(formData as any).closedAt || ''}
                onChange={handleChange}
              />
            </div>

            <div>
              <label className="form-label">Delivered Date</label>
              <Input
                type="date"
                name="deliveredAt"
                value={(formData as UpdateTicketData).deliveredAt || ''}
                onChange={handleChange}
              />
              <p className="mt-1 text-xs text-on-surface-variant">
                When the ticket was delivered to the customer. Used by the consultant evaluation (early / on time / late).
              </p>
            </div>
          </div>
        </div>
      )}

      {/* NOTIFICATION EMAILS SECTION - Create mode only */}
      {!isEdit && (
        <div className="space-y-4">
          <h3 className="form-section-title">Notification Emails</h3>
          <p className="text-sm text-on-surface-variant -mt-2">
            Add extra email addresses to be notified when this ticket is created.
          </p>
          <div className="space-y-3">
            <div className="flex gap-2">
              <div className="flex-1 relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-on-surface-variant pointer-events-none" />
                <Input
                  type="email"
                  value={notifyEmailInput}
                  onChange={(e) => { setNotifyEmailInput(e.target.value); setNotifyEmailError(null); }}
                  onKeyDown={handleNotifyEmailKeyDown}
                  placeholder="email@example.com"
                  className="pl-9"
                />
              </div>
              <Button type="button" variant="outline" onClick={addNotifyEmail} className="shrink-0">
                <Plus className="h-4 w-4 mr-1" />
                Add
              </Button>
            </div>

            {notifyEmailError && (
              <p className="text-sm text-error">{notifyEmailError}</p>
            )}

            {notifyEmails.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {notifyEmails.map((email) => (
                  <span
                    key={email}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-sm bg-surface-container border border-outline-variant"
                  >
                    <Mail className="h-3.5 w-3.5 text-on-surface-variant" />
                    {email}
                    <button
                      type="button"
                      onClick={() => removeNotifyEmail(email)}
                      className="ml-0.5 text-on-surface-variant hover:text-error transition-colors"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ATTACHMENTS SECTION */}
      <div className="space-y-4">
        <h3 className="form-section-title">Attachments</h3>
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <input
              type="file"
              accept="image/*,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/plain"
              onChange={handleFileChange}
              multiple
              className="hidden"
              id="attachment-upload"
            />
            <label htmlFor="attachment-upload">
              <Button
                type="button"
                variant="outline"
                className="cursor-pointer"
                onClick={() => document.getElementById('attachment-upload')?.click()}
                asChild
              >
                <span>
                  <Upload className="h-4 w-4 mr-2" />
                  Choose Files
                </span>
              </Button>
            </label>
            <span className="text-xs text-on-surface-variant">
              Images & Documents (PDF, Word, Excel, PowerPoint, TXT) · Max 10MB
            </span>
          </div>

          {attachmentError && (
            <div className="text-sm text-error bg-error/5 rounded-md p-2">
              {attachmentError}
            </div>
          )}

          {attachments.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-medium text-on-surface">
                Selected Files ({attachments.length})
              </p>
              <div className="space-y-2">
                {attachments.map((file, index) => (
                  <div
                    key={index}
                    className="flex items-center gap-3 p-3 bg-surface-container-low rounded-[0.75rem]"
                  >
                    {getFileIcon(file.type)}
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-on-surface truncate">{file.name}</p>
                      <p className="text-xs text-on-surface-variant">{formatFileSize(file.size)}</p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => removeAttachment(index)}
                    >
                      <X className="h-4 w-4 text-error" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="flex justify-end pt-4 mt-2">
        <Button type="submit">
          {isEdit ? 'Update Ticket' : 'Create Ticket'}
        </Button>
      </div>
    </form>
  );
}
