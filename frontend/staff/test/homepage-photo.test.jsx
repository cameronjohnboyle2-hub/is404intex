// Staff/field verification uses React Testing Library and Vitest to check React image preparation, consent and confirmed photo changes. Fixtures are test evidence, not proof of deployed services.
import React from 'react';
import {beforeEach,describe,expect,it,vi} from 'vitest';
import {render,screen,waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {HomepagePhoto} from '../src/HomepagePhoto.jsx';
import {request} from '../src/api.js';
vi.mock('../src/api.js',()=>({request:vi.fn()}));
beforeEach(()=>{request.mockReset();});

describe('Homepage photo controls',()=>{
  it('requires confirmation to remove the current image and keeps its identity in the request',async()=>{
    request.mockImplementation(async (_url,options)=>options?.method==='DELETE'?undefined:{photo:{id:'current-photo',url:'/api/public/site-photo',alt:'Fictional garden'}});
    const changed=vi.fn();const user=userEvent.setup();render(<HomepagePhoto onChanged={changed}/>);
    await user.click(await screen.findByRole('button',{name:'Remove homepage photo'}));
    expect(request.mock.calls.some(([,options])=>options?.method==='DELETE')).toBe(false);
    await user.click(screen.getByRole('button',{name:'Keep photo'}));
    expect(screen.getByRole('img',{name:'Fictional garden'})).toBeInTheDocument();
    await user.click(screen.getByRole('button',{name:'Remove homepage photo'}));
    await user.click(screen.getByRole('button',{name:'Confirm photo removal'}));
    await waitFor(()=>expect(request).toHaveBeenCalledWith('/api/staff/homepage-photo',{method:'DELETE',body:{expectedPhotoId:'current-photo',confirm:true}}));
    expect(await screen.findByRole('status')).toHaveTextContent('Photo removed from the homepage');
    expect(changed).toHaveBeenCalledWith(null);
  });
  it('keeps the current image visible when a removal conflicts with another update',async()=>{
    request.mockImplementation(async (_url,options)=>{
      if(options?.method==='DELETE')throw new Error('The homepage photo changed. Reload it before removing it.');
      return {photo:{id:'current-photo',url:'/api/public/site-photo',alt:'Fictional garden'}};
    });
    const user=userEvent.setup();render(<HomepagePhoto/>);
    await user.click(await screen.findByRole('button',{name:'Remove homepage photo'}));
    await user.click(screen.getByRole('button',{name:'Confirm photo removal'}));
    expect(await screen.findByRole('alert')).toHaveTextContent('The homepage photo changed');
    expect(screen.getByRole('img',{name:'Fictional garden'})).toBeInTheDocument();
  });
  it('shows guardian information only for a child and explains the only editable image area',async()=>{
    request.mockResolvedValue({photo:null});const user=userEvent.setup();render(<HomepagePhoto/>);
    expect(await screen.findByText('No homepage photo has been selected.')).toBeInTheDocument();
    expect(screen.getByText(/Other text sections do not have an image area/)).toBeInTheDocument();
    await user.click(screen.getByRole('button',{name:'Add a person shown'}));
    expect(screen.queryByLabelText('Guardian who gave permission *')).not.toBeInTheDocument();
    await user.click(screen.getByLabelText('This person is a child'));
    expect(screen.getByLabelText('Guardian who gave permission *')).toBeRequired();
  });
});
