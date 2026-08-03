'use client';

import React, { useState, useEffect } from 'react';
import { useUser, useAuth } from '@clerk/nextjs';
import {
  Plus,
  MessageSquare,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  FileText,
  FileUp,
  Sparkles
} from 'lucide-react';

export default function TemplatesPage() {
  const { user, isLoaded } = useUser();
  const { getToken } = useAuth();
  const [templates, setTemplates] = useState<any[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  // Form State
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  useEffect(() => {
    if (isLoaded && user) {
      fetchTemplates();
    }
  }, [isLoaded, user]);

  const fetchTemplates = async () => {
    try {
      const token = await getToken();
      const res = await fetch(`/api-backend/templates/list?profileId=${user?.id}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      setTemplates(data.templates || []);
    } catch (err) {
      console.error('Failed to fetch templates:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSave = async () => {
    if (!title || !content) {
      alert('Please fill in both the title and the message content.');
      return;
    }

    setIsSaving(true);
    const formData = new FormData();
    formData.append('profileId', user?.id || '');
    formData.append('title', title);
    formData.append('content', content);
    if (selectedFile) formData.append('file', selectedFile);

    try {
      const token = await getToken();
      const res = await fetch('/api-backend/templates/create', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData
      });

      const contentType = res.headers.get("content-type");
      if (contentType && contentType.indexOf("application/json") !== -1) {
        const data = await res.json();
        if (res.ok) {
          setShowForm(false);
          setTitle('');
          setContent('');
          setSelectedFile(null);
          fetchTemplates();
        } else {
          alert(`Error: ${data.error || 'Failed to save template'}`);
        }
      } else {
        const text = await res.text();
        console.error('Expected JSON but got:', text.substring(0, 100));
        alert('Server returned an invalid response. Verify that the backend server is fully operational.');
      }
    } catch (err) {
      console.error('Save failed:', err);
      alert('Could not establish contact with the backend. Please check connection.');
    } finally {
      setIsSaving(false);
    }
  };

  if (!isLoaded || isLoading) {
    return (
      <div className="p-8 min-h-[60vh] flex flex-col items-center justify-center">
        <Loader2 className="w-6 h-6 text-primary-600 animate-spin mb-3" />
        <span className="text-sm text-gray-500">Loading templates...</span>
      </div>
    );
  }

  return (
    <main className="p-8 max-w-6xl mx-auto">

      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8 pb-6 border-b border-gray-200">
        <div>
          <h2 className="text-2xl font-semibold text-gray-900 tracking-tight">Message templates</h2>
          <p className="text-gray-500 text-sm mt-1">Save reusable message templates for your campaigns.</p>
        </div>
        {!showForm && (
          <button
            onClick={() => setShowForm(true)}
            className="inline-flex items-center gap-2 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium px-4 py-2.5 rounded-lg shadow-xs transition-colors"
          >
            <Plus className="w-4 h-4" />
            New template
          </button>
        )}
      </div>

      {/* Creation form */}
      {showForm && (
        <div className="bg-white border border-gray-200 rounded-xl shadow-xs p-6 mb-8">
          <h3 className="text-lg font-semibold text-gray-900 mb-6">New template</h3>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-5">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Template name</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Welcome message"
                  className="w-full border border-gray-300 rounded-lg px-3.5 py-2.5 text-sm bg-white text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-colors"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Message content</label>
                <textarea
                  rows={6}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder={"Hello {name},\n\nYour order has been confirmed."}
                  className="w-full border border-gray-300 rounded-lg px-3.5 py-2.5 text-sm bg-white text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 resize-none transition-colors"
                />
                <div className="flex items-center gap-1.5 mt-2">
                  <Sparkles className="w-3.5 h-3.5 text-primary-500" />
                  <p className="text-xs text-gray-500">
                    Use <span className="text-gray-700 font-medium">{"{name}"}</span> to personalize with contact names.
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">Attachment (optional)</label>
                <div className="flex items-center gap-4 bg-gray-50 border border-gray-200 p-3.5 rounded-lg">
                  <input
                    type="file"
                    accept=".png,.jpg,.jpeg,.pdf,.mp4,.mp3"
                    onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                    className="flex-1 text-sm text-gray-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-gray-300 file:text-sm file:font-medium file:bg-white file:text-gray-700 hover:file:bg-gray-50 cursor-pointer"
                  />
                  {selectedFile && (
                    <button
                      onClick={() => setSelectedFile(null)}
                      className="text-danger-600 text-sm font-medium hover:text-danger-700"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Preview */}
            <div className="bg-gray-50 rounded-xl p-5 border border-gray-200 flex flex-col h-full justify-between">
              <div>
                <h4 className="text-sm font-medium text-gray-700 mb-3">Preview</h4>
                <div className="bg-white border border-gray-200 rounded-lg p-4 min-h-[160px]">
                  {selectedFile && (
                    <div className="mb-3 rounded-lg border border-gray-200 bg-gray-50 h-16 flex items-center justify-center">
                      <span className="text-xs text-gray-500">{selectedFile.name}</span>
                    </div>
                  )}
                  <p className="text-sm text-gray-700 whitespace-pre-wrap">{content || "Your message preview will appear here..."}</p>
                </div>
              </div>

              <div className="mt-6 flex gap-3 pt-4 border-t border-gray-200">
                <button
                  onClick={() => setShowForm(false)}
                  className="flex-1 px-4 py-2.5 bg-white hover:bg-gray-50 border border-gray-300 text-gray-700 text-sm font-medium rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSave}
                  disabled={isSaving}
                  className="flex-1 px-4 py-2.5 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium rounded-lg shadow-xs transition-colors disabled:opacity-50"
                >
                  {isSaving ? 'Saving...' : 'Save template'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Templates grid */}
      {templates.length === 0 ? (
        <div className="py-16 flex flex-col items-center justify-center border border-dashed border-gray-300 rounded-xl bg-gray-50/50">
          <div className="w-12 h-12 rounded-xl bg-white border border-gray-200 flex items-center justify-center mb-4 text-gray-400">
            <MessageSquare className="w-5 h-5" />
          </div>
          <h3 className="text-base font-medium text-gray-900 mb-1">No templates yet</h3>
          <p className="text-gray-500 text-sm max-w-sm text-center mb-6">Create reusable message templates to speed up your campaign creation.</p>
          <button
            onClick={() => setShowForm(true)}
            className="inline-flex items-center gap-2 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium px-4 py-2.5 rounded-lg shadow-xs transition-colors"
          >
            Create first template
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {templates.map((template) => (
            <div
              key={template.id}
              className="bg-white border border-gray-200 rounded-xl p-5 shadow-xs hover:shadow-sm transition-all group"
            >
              <div className="flex justify-between items-start mb-4">
                <div className="w-9 h-9 bg-primary-50 rounded-lg flex items-center justify-center text-primary-600">
                  <FileText className="w-4 h-4" />
                </div>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-success-50 text-success-700">
                  Active
                </span>
              </div>

              <h4 className="text-sm font-medium text-gray-900 mb-2 truncate group-hover:text-primary-600 transition-colors">{template.title}</h4>

              <div className="bg-gray-50 border border-gray-100 p-3.5 rounded-lg mb-4">
                <p className="text-sm text-gray-600 line-clamp-4 leading-relaxed whitespace-pre-wrap">{template.content}</p>
              </div>

              {template.media_url && (
                <a
                  href={template.media_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mb-4 block px-3 py-2 bg-primary-50 border border-primary-100 hover:bg-primary-100 rounded-lg text-primary-700 text-xs font-medium transition-colors"
                >
                  <span className="flex items-center gap-2">
                    <FileUp className="w-3.5 h-3.5" />
                    View attachment
                  </span>
                </a>
              )}

              <div className="flex items-center justify-between pt-3.5 border-t border-gray-100 text-xs text-gray-500">
                <span>
                  Created {new Date(template.created_at).toLocaleDateString(undefined, { month: 'short', day: '2-digit', year: 'numeric' })}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
