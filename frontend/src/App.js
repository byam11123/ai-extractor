import { useState, useEffect } from 'react';
import '@/App.css';
import axios from 'axios';
import { Upload, FileText, Trash2, Loader2, CheckCircle, AlertCircle, Eye, Edit, Download, X, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

function App() {
  const [isLoading, setIsLoading] = useState(false);
  const [lineItems, setLineItems] = useState([]);
  const [selectedFile, setSelectedFile] = useState(null);
  const [error, setError] = useState('');
  const [viewBillDialog, setViewBillDialog] = useState(false);
  const [billImage, setBillImage] = useState('');
  const [editDialog, setEditDialog] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [editFormData, setEditFormData] = useState({});

  useEffect(() => {
    fetchLineItems();
  }, []);

  const fetchLineItems = async () => {
    try {
      const response = await axios.get(`${API}/line-items`);
      setLineItems(response.data.data || []);
    } catch (e) {
      console.error('Failed to fetch line items:', e);
    }
  };

  const handleFileChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      const validTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
      if (!validTypes.includes(file.type)) {
        setError('Please upload a valid image file (JPG, PNG, WEBP)');
        setSelectedFile(null);
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        setError('File size must be less than 10MB');
        setSelectedFile(null);
        return;
      }
      setSelectedFile(file);
      setError('');
    }
  };

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!selectedFile) {
      setError('Please select a file');
      return;
    }

    setIsLoading(true);
    setError('');

    const formData = new FormData();
    formData.append('file', selectedFile);

    try {
      const response = await axios.post(`${API}/invoices/extract`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      if (response.data.success) {
        toast.success(`Extracted ${response.data.data.count} line items successfully!`);
        fetchLineItems();
        setSelectedFile(null);
        document.getElementById('file-upload').value = '';
      } else {
        setError(response.data.error || 'Failed to extract invoice');
        toast.error('Extraction failed');
      }
    } catch (e) {
      console.error('Upload error:', e);
      let errorMsg = e.response?.data?.detail || 'Failed to extract invoice. Please try again.';
      
      // Friendly message for JSON parsing errors
      if (errorMsg.includes('JSON') || errorMsg.includes('parse')) {
        errorMsg = 'AI response parsing failed. Please try uploading the image again. Tip: Ensure the invoice is clear and well-lit.';
      }
      
      setError(errorMsg);
      toast.error('Extraction failed - please retry');
    } finally {
      setIsLoading(false);
    }
  };

  const handleDelete = async (itemId) => {
    if (!window.confirm('Are you sure you want to delete this line item?')) return;
    
    try {
      await axios.delete(`${API}/line-items/${itemId}`);
      toast.success('Line item deleted');
      fetchLineItems();
    } catch (e) {
      console.error('Delete error:', e);
      toast.error('Failed to delete line item');
    }
  };

  const handleViewBill = async (itemId) => {
    try {
      const response = await axios.get(`${API}/line-items/${itemId}/bill-image`);
      setBillImage(response.data.data.billImageBase64);
      setViewBillDialog(true);
    } catch (e) {
      console.error('View bill error:', e);
      toast.error('Failed to load bill image');
    }
  };

  const handleEdit = (item) => {
    setEditingItem(item);
    setEditFormData({
      supplierName: item.supplierName || '',
      supplierAddress: item.supplierAddress || '',
      supplierState: item.supplierState || '',
      gstin: item.gstin || '',
      natureOfPurchase: item.natureOfPurchase || '',
      billNo: item.billNo || '',
      billDate: item.billDate || '',
      hsn: item.hsn || '',
      description: item.description || '',
      quantity: item.quantity || 0,
      unit: item.unit || '',
      taxRate: item.taxRate || '',
      rate: item.rate || 0,
      taxableAmount: item.taxableAmount || 0,
      igst: item.igst || 0,
      cgst: item.cgst || 0,
      sgst: item.sgst || 0,
      totalAmount: item.totalAmount || 0,
    });
    setEditDialog(true);
  };

  const handleSaveEdit = async () => {
    try {
      await axios.put(`${API}/line-items/${editingItem.id}`, editFormData);
      toast.success('Line item updated successfully');
      setEditDialog(false);
      setEditingItem(null);
      fetchLineItems();
    } catch (e) {
      console.error('Update error:', e);
      toast.error('Failed to update line item');
    }
  };

  const handleExport = async (format) => {
    try {
      const response = await axios.get(`${API}/export/${format}`, {
        responseType: 'blob'
      });
      
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      const ext = format === 'xlsx' ? 'xlsx' : 'csv';
      link.setAttribute('download', `invoice_data_${Date.now()}.${ext}`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      
      toast.success(`Exported to ${format.toUpperCase()} successfully!`);
    } catch (e) {
      console.error('Export error:', e);
      toast.error(`Failed to export to ${format.toUpperCase()}`);
    }
  };

  const handleClearAll = async () => {
    if (!window.confirm('Are you sure you want to delete ALL line items? This cannot be undone.')) return;
    
    try {
      await axios.delete(`${API}/line-items`);
      toast.success('All line items cleared');
      fetchLineItems();
    } catch (e) {
      console.error('Clear all error:', e);
      toast.error('Failed to clear all line items');
    }
  };

  const formatCurrency = (amount) => {
    return new Intl.NumberFormat('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  };

  return (
    <div className="App">
      <div className="min-h-screen">
        {/* Hero Section */}
        <div className="hero-section">
          <div className="hero-content">
            <div className="hero-badge" data-testid="hero-badge">
              <FileText className="w-4 h-4" />
              <span>AI-Powered Solution</span>
            </div>
            <h1 className="hero-title" data-testid="hero-title">
              Smart Invoice
              <span className="gradient-text"> Data Sheet</span>
            </h1>
            <p className="hero-description" data-testid="hero-description">
              Extract and manage invoice data in spreadsheet format with AI technology
            </p>
          </div>
        </div>

        {/* Main Content */}
        <div className="container">
          {/* Upload Card */}
          <Card className="upload-card" data-testid="upload-card">
            <CardHeader>
              <CardTitle className="card-title">
                <Upload className="w-5 h-5" />
                Upload Invoice
              </CardTitle>
              <CardDescription>Upload multiple invoices - all data will be added to the sheet below</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleUpload} className="space-y-4">
                <div className="upload-area" data-testid="upload-area">
                  <input
                    id="file-upload"
                    type="file"
                    accept="image/jpeg,image/jpg,image/png,image/webp"
                    onChange={handleFileChange}
                    className="file-input"
                    data-testid="file-input"
                  />
                  <label htmlFor="file-upload" className="upload-label">
                    <div className="upload-icon">
                      {selectedFile ? (
                        <CheckCircle className="w-12 h-12 text-emerald-500" />
                      ) : (
                        <Upload className="w-12 h-12" />
                      )}
                    </div>
                    <div className="upload-text">
                      {selectedFile ? (
                        <>
                          <span className="font-semibold text-emerald-600">{selectedFile.name}</span>
                          <span className="text-sm">Click to change file</span>
                        </>
                      ) : (
                        <>
                          <span className="font-semibold">Click to upload invoice</span>
                          <span className="text-sm">JPG, PNG, WEBP (Max 10MB)</span>
                        </>
                      )}
                    </div>
                  </label>
                </div>

                {error && (
                  <Alert variant="destructive" data-testid="error-alert">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                )}

                <div className="flex gap-2">
                  <Button
                    type="submit"
                    disabled={isLoading || !selectedFile}
                    className="flex-1 action-button"
                    data-testid="extract-button"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        Extracting Data...
                      </>
                    ) : (
                      <>
                        <FileText className="w-4 h-4 mr-2" />
                        Extract & Add to Sheet
                      </>
                    )}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          {/* Data Sheet */}
          {lineItems.length > 0 && (
            <Card className="data-sheet-card" data-testid="data-sheet-card">
              <CardHeader>
                <div className="sheet-header">
                  <div>
                    <CardTitle className="text-2xl" data-testid="sheet-title">
                      Invoice Data Sheet
                    </CardTitle>
                    <CardDescription>{lineItems.length} line items extracted</CardDescription>
                  </div>
                  <div className="flex gap-2 flex-wrap">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleExport('xlsx')}
                      data-testid="export-xlsx-button"
                    >
                      <Download className="w-4 h-4 mr-2" />
                      Export XLSX
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleExport('csv')}
                      data-testid="export-csv-button"
                    >
                      <Download className="w-4 h-4 mr-2" />
                      Export CSV
                    </Button>
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={handleClearAll}
                      data-testid="clear-all-button"
                    >
                      <Trash2 className="w-4 h-4 mr-2" />
                      Clear All
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <div className="sheet-table-container">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="sticky-col">S/No.</TableHead>
                        <TableHead>Supplier</TableHead>
                        <TableHead>Address</TableHead>
                        <TableHead>State</TableHead>
                        <TableHead>GSTN</TableHead>
                        <TableHead>Nature</TableHead>
                        <TableHead>Bill No.</TableHead>
                        <TableHead>Bill Date</TableHead>
                        <TableHead>HSN</TableHead>
                        <TableHead>Description</TableHead>
                        <TableHead className="text-right">Qty</TableHead>
                        <TableHead>Unit</TableHead>
                        <TableHead>Tax Rate</TableHead>
                        <TableHead className="text-right">Rate</TableHead>
                        <TableHead className="text-right">Taxable Amt</TableHead>
                        <TableHead className="text-right">IGST</TableHead>
                        <TableHead className="text-right">CGST</TableHead>
                        <TableHead className="text-right">SGST</TableHead>
                        <TableHead className="text-right">Total</TableHead>
                        <TableHead className="sticky-action">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {lineItems.map((item) => (
                        <TableRow key={item.id}>
                          <TableCell className="sticky-col font-medium">{item.sNo}</TableCell>
                          <TableCell className="whitespace-nowrap">{item.supplierName}</TableCell>
                          <TableCell className="max-w-xs truncate">{item.supplierAddress || '-'}</TableCell>
                          <TableCell>{item.supplierState || '-'}</TableCell>
                          <TableCell>{item.gstin || '-'}</TableCell>
                          <TableCell>{item.natureOfPurchase || '-'}</TableCell>
                          <TableCell>{item.billNo}</TableCell>
                          <TableCell>{item.billDate}</TableCell>
                          <TableCell>{item.hsn || '-'}</TableCell>
                          <TableCell className="max-w-xs">{item.description}</TableCell>
                          <TableCell className="text-right">{item.quantity}</TableCell>
                          <TableCell>{item.unit || '-'}</TableCell>
                          <TableCell>{item.taxRate || '-'}</TableCell>
                          <TableCell className="text-right">{formatCurrency(item.rate)}</TableCell>
                          <TableCell className="text-right">{formatCurrency(item.taxableAmount)}</TableCell>
                          <TableCell className="text-right">{formatCurrency(item.igst)}</TableCell>
                          <TableCell className="text-right">{formatCurrency(item.cgst)}</TableCell>
                          <TableCell className="text-right">{formatCurrency(item.sgst)}</TableCell>
                          <TableCell className="text-right font-semibold">{formatCurrency(item.totalAmount)}</TableCell>
                          <TableCell className="sticky-action">
                            <div className="flex gap-1">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleEdit(item)}
                                data-testid="edit-button"
                              >
                                <Edit className="w-4 h-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleViewBill(item.id)}
                                data-testid="view-bill-button"
                              >
                                <Eye className="w-4 h-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleDelete(item.id)}
                                className="text-red-600 hover:text-red-700 hover:bg-red-50"
                                data-testid="delete-button"
                              >
                                <Trash2 className="w-4 h-4" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          )}

          {lineItems.length === 0 && !isLoading && (
            <Card className="empty-state-card">
              <CardContent className="text-center py-12">
                <FileText className="w-16 h-16 mx-auto mb-4 text-gray-300" />
                <h3 className="text-xl font-semibold mb-2">No invoice data yet</h3>
                <p className="text-gray-500">Upload your first invoice to get started</p>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {/* View Bill Dialog */}
      <Dialog open={viewBillDialog} onOpenChange={setViewBillDialog}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-auto">
          <DialogHeader>
            <DialogTitle>Invoice Bill</DialogTitle>
          </DialogHeader>
          <div className="mt-4">
            {billImage && (
              <img
                src={`data:image/jpeg;base64,${billImage}`}
                alt="Invoice Bill"
                className="w-full h-auto rounded-lg border"
              />
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Edit Dialog */}
      <Dialog open={editDialog} onOpenChange={setEditDialog}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-auto">
          <DialogHeader>
            <DialogTitle>Edit Line Item</DialogTitle>
          </DialogHeader>
          <div className="mt-4 space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-sm font-medium">Supplier Name</label>
                <Input
                  value={editFormData.supplierName || ''}
                  onChange={(e) => setEditFormData({...editFormData, supplierName: e.target.value})}
                />
              </div>
              <div>
                <label className="text-sm font-medium">GSTN</label>
                <Input
                  value={editFormData.gstin || ''}
                  onChange={(e) => setEditFormData({...editFormData, gstin: e.target.value})}
                />
              </div>
              <div className="col-span-2">
                <label className="text-sm font-medium">Address</label>
                <Input
                  value={editFormData.supplierAddress || ''}
                  onChange={(e) => setEditFormData({...editFormData, supplierAddress: e.target.value})}
                />
              </div>
              <div>
                <label className="text-sm font-medium">State</label>
                <Input
                  value={editFormData.supplierState || ''}
                  onChange={(e) => setEditFormData({...editFormData, supplierState: e.target.value})}
                />
              </div>
              <div>
                <label className="text-sm font-medium">Nature of Purchase</label>
                <Input
                  value={editFormData.natureOfPurchase || ''}
                  onChange={(e) => setEditFormData({...editFormData, natureOfPurchase: e.target.value})}
                />
              </div>
              <div>
                <label className="text-sm font-medium">Bill No.</label>
                <Input
                  value={editFormData.billNo || ''}
                  onChange={(e) => setEditFormData({...editFormData, billNo: e.target.value})}
                />
              </div>
              <div>
                <label className="text-sm font-medium">Bill Date</label>
                <Input
                  value={editFormData.billDate || ''}
                  onChange={(e) => setEditFormData({...editFormData, billDate: e.target.value})}
                />
              </div>
              <div>
                <label className="text-sm font-medium">HSN</label>
                <Input
                  value={editFormData.hsn || ''}
                  onChange={(e) => setEditFormData({...editFormData, hsn: e.target.value})}
                />
              </div>
              <div className="col-span-2">
                <label className="text-sm font-medium">Description</label>
                <Input
                  value={editFormData.description || ''}
                  onChange={(e) => setEditFormData({...editFormData, description: e.target.value})}
                />
              </div>
              <div>
                <label className="text-sm font-medium">Quantity</label>
                <Input
                  type="number"
                  step="0.01"
                  value={editFormData.quantity || 0}
                  onChange={(e) => setEditFormData({...editFormData, quantity: parseFloat(e.target.value)})}
                />
              </div>
              <div>
                <label className="text-sm font-medium">Unit</label>
                <Input
                  value={editFormData.unit || ''}
                  onChange={(e) => setEditFormData({...editFormData, unit: e.target.value})}
                />
              </div>
              <div>
                <label className="text-sm font-medium">Tax Rate</label>
                <Input
                  value={editFormData.taxRate || ''}
                  onChange={(e) => setEditFormData({...editFormData, taxRate: e.target.value})}
                />
              </div>
              <div>
                <label className="text-sm font-medium">Rate</label>
                <Input
                  type="number"
                  step="0.01"
                  value={editFormData.rate || 0}
                  onChange={(e) => setEditFormData({...editFormData, rate: parseFloat(e.target.value)})}
                />
              </div>
              <div>
                <label className="text-sm font-medium">Taxable Amount</label>
                <Input
                  type="number"
                  step="0.01"
                  value={editFormData.taxableAmount || 0}
                  onChange={(e) => setEditFormData({...editFormData, taxableAmount: parseFloat(e.target.value)})}
                />
              </div>
              <div>
                <label className="text-sm font-medium">IGST</label>
                <Input
                  type="number"
                  step="0.01"
                  value={editFormData.igst || 0}
                  onChange={(e) => setEditFormData({...editFormData, igst: parseFloat(e.target.value)})}
                />
              </div>
              <div>
                <label className="text-sm font-medium">CGST</label>
                <Input
                  type="number"
                  step="0.01"
                  value={editFormData.cgst || 0}
                  onChange={(e) => setEditFormData({...editFormData, cgst: parseFloat(e.target.value)})}
                />
              </div>
              <div>
                <label className="text-sm font-medium">SGST</label>
                <Input
                  type="number"
                  step="0.01"
                  value={editFormData.sgst || 0}
                  onChange={(e) => setEditFormData({...editFormData, sgst: parseFloat(e.target.value)})}
                />
              </div>
              <div>
                <label className="text-sm font-medium">Total Amount</label>
                <Input
                  type="number"
                  step="0.01"
                  value={editFormData.totalAmount || 0}
                  onChange={(e) => setEditFormData({...editFormData, totalAmount: parseFloat(e.target.value)})}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-4">
              <Button variant="outline" onClick={() => setEditDialog(false)}>
                <X className="w-4 h-4 mr-2" />
                Cancel
              </Button>
              <Button onClick={handleSaveEdit}>
                <Save className="w-4 h-4 mr-2" />
                Save Changes
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default App;